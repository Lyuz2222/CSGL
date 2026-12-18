"""CSGL 流程的 L1 契约校验。

validate_flow() 始终返回结构化的错误列表，不抛裸异常；每条错误对应
{node_id, code, message}，供 CLI、画布和 AST 构建器统一消费。
"""

from __future__ import annotations

import keyword
from collections import deque
from dataclasses import dataclass
from typing import Any, Mapping

from backend import config

# 节点类型 -> 该类型必须提供的非空字符串字段。
NODE_TYPES: dict[str, tuple[str, ...]] = {
    "start": (),
    "end": (),
    "print": ("expr",),
    "assign": ("var", "expr"),
    "if": ("cond",),
    "loop": ("cond",),
    "call": ("func",),
    "comment": ("text",),
    "input": ("var", "prompt"),
    "math": ("var", "left", "op", "right"),
    "list_append": ("list_name", "value"),
    "list_get": ("list_name", "index", "var"),
    "func_def": ("name",),
    "return": (),
    "call_func": ("func",),
    "for_range": ("var", "start", "end"),
    "break_node": (),
    "continue_node": (),
    "list_create": ("var",),
    "list_set": ("list_name", "index", "expr"),
    "list_len": ("var", "list_name"),
    "list_pop": ("list_name",),
    "list_sort": ("list_name",),
    "list_slice": ("var", "list_name"),
    "dict_create": ("var",),
    "dict_set": ("dict_name", "key_expr", "value_expr"),
    "dict_get": ("var", "dict_name", "key_expr"),
    "dict_has": ("var", "dict_name", "key_expr"),
    "math_advanced": ("var", "op"),
    "string_op": ("var", "op", "left"),
    "type_convert": ("var", "target", "expr"),
    "assert_node": ("cond",),
}

_MATH_ADVANCED_OPS = frozenset({"pow", "floordiv", "mod", "abs", "min", "max"})
_STRING_OPS = frozenset({"concat", "upper", "lower", "len", "slice"})
_TYPE_TARGETS = frozenset({"int", "float", "str", "bool"})
_TERMINATORS = frozenset({"return", "break_node", "continue_node"})

_MATH_OPS = frozenset({"+", "-", "*", "/", "%"})

# 不参与控制流与可达性检查的节点类型。
_NON_EXECUTABLE = frozenset({"comment"})


@dataclass(frozen=True)
class ValidationIssue:
    """一条 L1 校验错误。"""

    node_id: str
    code: str
    message: str

    def as_dict(self) -> dict[str, str]:
        """返回可 JSON 序列化的错误字典。"""
        return {"node_id": self.node_id, "code": self.code, "message": self.message}


def validate_flow(flow: Mapping[str, Any]) -> list[ValidationIssue]:
    """校验流程并返回 L1 错误列表（合法时为空列表）。"""
    issues: list[ValidationIssue] = []
    node_by_id = _collect_nodes(flow, issues)

    for node_id, node in node_by_id.items():
        _validate_node_fields(node_id, node, issues)

    outgoing, incoming = _collect_edges(flow, node_by_id, issues)
    _validate_starts(node_by_id, issues)
    _validate_outgoing(node_by_id, outgoing, incoming, issues)
    _validate_functions(node_by_id, outgoing, incoming, issues)
    _validate_loop_membership(node_by_id, outgoing, incoming, issues)
    _validate_reachability(node_by_id, outgoing, issues)

    issues.sort(key=lambda issue: (issue.node_id, issue.code, issue.message))
    return issues


def _collect_nodes(
    flow: Mapping[str, Any], issues: list[ValidationIssue]
) -> dict[str, Mapping[str, Any]]:
    """按 id 收集节点，重复 id 只保留第一个并记录错误。"""
    node_by_id: dict[str, Mapping[str, Any]] = {}
    for node in flow.get("nodes", []):
        node_id = str(node.get("id", ""))
        if node_id in node_by_id:
            issues.append(
                ValidationIssue(
                    node_id,
                    "DUPLICATE_NODE_ID",
                    f"节点 id“{node_id}”重复，后出现的节点已被忽略",
                )
            )
            continue
        node_by_id[node_id] = node
    return node_by_id


def _validate_node_fields(
    node_id: str, node: Mapping[str, Any], issues: list[ValidationIssue]
) -> None:
    """检查节点类型、必需字段与字段类型。"""
    node_type = node.get("type")
    if node_type in config.FUNCTION_NODE_TYPES and not config.allows_functions():
        issues.append(
            ValidationIssue(
                node_id,
                "MODE_UNSUPPORTED_FUNCTION",
                "教育版不支持自定义函数，请使用标准版",
            )
        )
        return
    if node_type in config.EXPERIMENTAL_NODE_TYPES and not config.allows_experimental_nodes():
        message = (
            "教育版不支持该实验性节点"
            if config.is_edu()
            else "标准版不支持实验性节点，请使用实验版"
        )
        issues.append(
            ValidationIssue(
                node_id,
                "MODE_UNSUPPORTED_EXPERIMENTAL",
                message,
            )
        )
        return
    if config.is_edu() and node_type in config.EDU_BLOCKED_NODE_TYPES:
        issues.append(
            ValidationIssue(
                node_id,
                "MODE_UNSUPPORTED_NODE",
                f"教育版不支持该高级节点：{node_type}",
            )
        )
        return

    if node_type not in NODE_TYPES:
        issues.append(
            ValidationIssue(
                node_id,
                "UNKNOWN_NODE_TYPE",
                f"节点“{node_id}”的类型“{node_type}”未知",
            )
        )
        return

    for field_name in NODE_TYPES[node_type]:
        value = node.get(field_name)
        if not isinstance(value, str) or not value.strip():
            issues.append(
                ValidationIssue(
                    node_id,
                    "MISSING_FIELD",
                    f"节点“{node_id}”是 {node_type} 节点，但缺少非空字符串字段 {field_name}",
                )
            )

    if node_type == "call":
        args = node.get("args", [])
        if not isinstance(args, list) or any(not isinstance(arg, str) for arg in args):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 args 必须是字符串数组",
                )
            )

    if node_type == "math":
        op = node.get("op")
        if isinstance(op, str) and op not in _MATH_OPS:
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 op 必须是 + - * / % 之一",
                )
            )

    if node_type == "func_def":
        name = node.get("name")
        if isinstance(name, str) and (
            not name.isidentifier() or keyword.iskeyword(name)
        ):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"函数名“{name}”不是合法标识符",
                )
            )
        params = node.get("params", [])
        if not isinstance(params, list) or any(
            not isinstance(param, str) for param in params
        ):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 params 必须是字符串数组",
                )
            )
        elif len(set(params)) != len(params) or any(
            not param.isidentifier() or keyword.iskeyword(param)
            for param in params
        ):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 params 必须是唯一合法标识符",
                )
            )

    if node_type == "call_func":
        args = node.get("args", [])
        if not isinstance(args, list) or any(
            not isinstance(arg, str) for arg in args
        ):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 args 必须是字符串数组",
                )
            )

    if node_type in {"list_create"}:
        items = node.get("items", [])
        if not isinstance(items, list) or any(
            not isinstance(item, str) for item in items
        ):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 items 必须是字符串数组",
                )
            )

    if node_type == "list_sort":
        reverse = node.get("reverse", False)
        if not isinstance(reverse, bool):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 reverse 必须是布尔值",
                )
            )

    if node_type == "dict_create":
        entries = node.get("entries", [])
        valid = isinstance(entries, list) and all(
            isinstance(entry, dict)
            and isinstance(entry.get("key_expr"), str)
            and isinstance(entry.get("value_expr"), str)
            for entry in entries
        )
        if not valid:
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 entries 必须是 key_expr/value_expr 数组",
                )
            )

    if node_type == "math_advanced":
        op = node.get("op")
        if isinstance(op, str) and op not in _MATH_ADVANCED_OPS:
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 op 必须是 pow/floordiv/mod/abs/min/max 之一",
                )
            )
        operands = node.get("operands", [])
        if not isinstance(operands, list) or any(
            not isinstance(item, str) for item in operands
        ):
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 operands 必须是字符串数组",
                )
            )
        elif isinstance(op, str):
            expected = {"abs": 1, "pow": 2, "floordiv": 2, "mod": 2}
            if op in expected and len(operands) != expected[op]:
                issues.append(
                    ValidationIssue(
                        node_id,
                        "INVALID_FIELD",
                        f"节点“{node_id}”的 {op} 需要 {expected[op]} 个操作数",
                    )
                )
            if op in {"min", "max"} and len(operands) < 1:
                issues.append(
                    ValidationIssue(
                        node_id,
                        "INVALID_FIELD",
                        f"节点“{node_id}”的 {op} 至少需要 1 个操作数",
                    )
                )

    if node_type == "string_op":
        op = node.get("op")
        if isinstance(op, str) and op not in _STRING_OPS:
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 op 必须是 concat/upper/lower/len/slice 之一",
                )
            )
        if op in {"concat", "slice"} and not node.get("right"):
            issues.append(
                ValidationIssue(
                    node_id,
                    "MISSING_FIELD",
                    f"节点“{node_id}”的 {op} 操作缺少 right 表达式",
                )
            )

    if node_type == "type_convert":
        target = node.get("target")
        if isinstance(target, str) and target not in _TYPE_TARGETS:
            issues.append(
                ValidationIssue(
                    node_id,
                    "INVALID_FIELD",
                    f"节点“{node_id}”的 target 必须是 int/float/str/bool 之一",
                )
            )

    expr_lines = node.get("expr_lines")
    if expr_lines is not None and (
        isinstance(expr_lines, bool) or not isinstance(expr_lines, int) or expr_lines < 1
    ):
        issues.append(
            ValidationIssue(
                node_id,
                "INVALID_FIELD",
                f"节点“{node_id}”的 expr_lines 必须是正整数",
            )
        )


def _collect_edges(
    flow: Mapping[str, Any],
    node_by_id: Mapping[str, Mapping[str, Any]],
    issues: list[ValidationIssue],
) -> tuple[dict[str, list[tuple[str, str | None]]], dict[str, list[str]]]:
    """收集出边/入边，并报告指向不存在节点的边。"""
    outgoing: dict[str, list[tuple[str, str | None]]] = {node_id: [] for node_id in node_by_id}
    incoming: dict[str, list[str]] = {node_id: [] for node_id in node_by_id}

    for index, edge in enumerate(flow.get("edges", []), start=1):
        source = str(edge.get("from", ""))
        target = str(edge.get("to", ""))
        label = edge.get("label")
        source_exists = source in node_by_id
        target_exists = target in node_by_id
        if not source_exists:
            issues.append(
                ValidationIssue(
                    source,
                    "UNKNOWN_EDGE_NODE",
                    f"边 #{index} 的起点“{source}”不存在",
                )
            )
        if not target_exists:
            issues.append(
                ValidationIssue(
                    target,
                    "UNKNOWN_EDGE_NODE",
                    f"边 #{index} 的终点“{target}”不存在",
                )
            )
        if source_exists and target_exists:
            outgoing[source].append((target, label))
            incoming[target].append(source)

    return outgoing, incoming


def _validate_starts(
    node_by_id: Mapping[str, Mapping[str, Any]], issues: list[ValidationIssue]
) -> None:
    """要求流程恰好有一个 start 节点。"""
    starts = sorted(
        node_id for node_id, node in node_by_id.items() if node.get("type") == "start"
    )
    if not starts:
        issues.append(ValidationIssue("", "NO_START", "流程缺少 start 节点"))
        return
    if len(starts) > 1:
        for node_id in starts:
            issues.append(
                ValidationIssue(
                    node_id,
                    "MULTIPLE_START",
                    f"流程存在多个 start 节点：{', '.join(starts)}",
                )
            )


def _validate_outgoing(
    node_by_id: Mapping[str, Mapping[str, Any]],
    outgoing: Mapping[str, list[tuple[str, str | None]]],
    incoming: Mapping[str, list[str]],
    issues: list[ValidationIssue],
) -> None:
    """检查死端、if 分支标记、loop 分支与回边、end 出边。"""
    terminators = {
        node_id
        for node_id, node in node_by_id.items()
        if node.get("type") in _TERMINATORS
    }
    for node_id, node in node_by_id.items():
        node_type = node.get("type")
        edges = outgoing[node_id]
        labels = [label for _target, label in edges]

        if node_type == "end":
            if edges:
                issues.append(
                    ValidationIssue(
                        node_id,
                        "EDGE_FROM_END",
                        f"end 节点“{node_id}”不允许有出边",
                    )
                )
            continue

        if node_type in _NON_EXECUTABLE:
            continue

        if node_type in _TERMINATORS:
            if edges:
                issues.append(
                    ValidationIssue(
                        node_id,
                        "TERMINATOR_HAS_OUTGOING",
                        f"{node_type} 节点“{node_id}”不允许有出边",
                    )
                )
            continue

        if not edges:
            issues.append(
                ValidationIssue(
                    node_id,
                    "DEAD_END",
                    f"节点“{node_id}”没有出边，也不是 end 节点",
                )
            )

        if node_type == "if":
            for label in ("true", "false"):
                if labels.count(label) != 1:
                    issues.append(
                        ValidationIssue(
                            node_id,
                            "IF_MISSING_BRANCH",
                            f"if 节点“{node_id}”必须恰有一条 label 为 {label} 的出边",
                        )
                    )
            extra = [label for label in labels if label not in ("true", "false")]
            if extra:
                issues.append(
                    ValidationIssue(
                        node_id,
                        "IF_INVALID_BRANCH",
                        f"if 节点“{node_id}”存在非法分支标记：{', '.join(map(str, extra))}",
                    )
                )

        if node_type in {"loop", "for_range"}:
            for label in ("body", "exit"):
                if labels.count(label) != 1:
                    issues.append(
                        ValidationIssue(
                            node_id,
                            "LOOP_MISSING_BRANCH",
                            f"{node_type} 节点“{node_id}”必须恰有一条 label 为 {label} 的出边",
                        )
                    )
            body_targets = [target for target, label in edges if label == "body"]
            if body_targets and not _can_reach(body_targets[0], node_id, outgoing):
                issues.append(
                    ValidationIssue(
                        node_id,
                        "LOOP_MISSING_BACK_EDGE",
                        f"{node_type} 节点“{node_id}”的 body 分支没有回到自身的回边",
                    )
                )
            exit_targets = [target for target, label in edges if label == "exit"]
            if body_targets and exit_targets:
                _validate_loop_body(
                    node_id,
                    body_targets[0],
                    exit_targets[0],
                    outgoing,
                    incoming,
                    issues,
                    terminators,
                )


def _function_owned_nodes(
    node_by_id: Mapping[str, Mapping[str, Any]],
    outgoing: Mapping[str, list[tuple[str, str | None]]],
) -> set[str]:
    """返回 func_def 自身及其函数体可达节点。"""
    owned: set[str] = set()
    for node_id, node in node_by_id.items():
        if node.get("type") != "func_def":
            continue
        owned.add(node_id)
        for target, _label in outgoing.get(node_id, []):
            owned |= _reachable_from(target, outgoing)
    return owned


def _validate_functions(
    node_by_id: Mapping[str, Mapping[str, Any]],
    outgoing: Mapping[str, list[tuple[str, str | None]]],
    incoming: Mapping[str, list[str]],
    issues: list[ValidationIssue],
) -> None:
    """校验函数定义、返回位置、调用与参数数量。"""
    definitions = {
        node_id: node
        for node_id, node in node_by_id.items()
        if node.get("type") == "func_def"
    }
    by_name: dict[str, str] = {}
    for node_id, node in sorted(definitions.items()):
        name = node.get("name")
        if isinstance(name, str):
            if name in by_name:
                issues.append(
                    ValidationIssue(
                        node_id,
                        "DUPLICATE_FUNCTION",
                        f"函数名“{name}”重复",
                    )
                )
            else:
                by_name[name] = node_id
        if incoming.get(node_id):
            issues.append(
                ValidationIssue(
                    node_id,
                    "FUNC_DEF_HAS_INCOMING",
                    f"func_def 节点“{node_id}”不允许有入边",
                )
            )
        if len(outgoing.get(node_id, [])) != 1:
            issues.append(
                ValidationIssue(
                    node_id,
                    "FUNC_DEF_BODY",
                    f"func_def 节点“{node_id}”必须恰有一条进入函数体的出边",
                )
            )

    owned = _function_owned_nodes(node_by_id, outgoing)
    for node_id, node in node_by_id.items():
        if node.get("type") == "return" and node_id not in owned:
            issues.append(
                ValidationIssue(
                    node_id,
                    "RETURN_OUTSIDE_FUNCTION",
                    "return 节点只能出现在函数体内",
                )
            )
        if node.get("type") == "call_func":
            func = node.get("func")
            if func not in by_name:
                issues.append(
                    ValidationIssue(
                        node_id,
                        "UNDEFINED_FUNCTION",
                        f"调用了未定义的函数“{func}”",
                    )
                )
            else:
                definition = node_by_id[by_name[func]]
                params = definition.get("params", [])
                args = node.get("args", [])
                if (
                    isinstance(params, list)
                    and isinstance(args, list)
                    and len(params) != len(args)
                ):
                    issues.append(
                        ValidationIssue(
                            node_id,
                            "ARGUMENT_COUNT_MISMATCH",
                            f"函数“{func}”需要 {len(params)} 个参数，但传入了 {len(args)} 个",
                        )
                    )


def _validate_loop_membership(
    node_by_id: Mapping[str, Mapping[str, Any]],
    outgoing: Mapping[str, list[tuple[str, str | None]]],
    incoming: Mapping[str, list[str]],
    issues: list[ValidationIssue],
) -> None:
    """确保 break/continue 位于某个循环体内。"""
    body_forward: set[str] = set()
    for node_id, node in node_by_id.items():
        if node.get("type") not in {"loop", "for_range"}:
            continue
        edges = outgoing.get(node_id, [])
        body_targets = [target for target, label in edges if label == "body"]
        exit_targets = [target for target, label in edges if label == "exit"]
        if not body_targets or not exit_targets:
            continue
        boundary = {node_id, exit_targets[0]}
        body_forward |= _reachable_avoiding(body_targets[0], boundary, outgoing)

    for node_id, node in node_by_id.items():
        if (
            node.get("type") in {"break_node", "continue_node"}
            and node_id not in body_forward
        ):
            issues.append(
                ValidationIssue(
                    node_id,
                    "LOOP_CONTROL_OUTSIDE_LOOP",
                    f"{node.get('type')} 节点“{node_id}”只能出现在循环体内",
                )
            )


def _validate_reachability(
    node_by_id: Mapping[str, Mapping[str, Any]],
    outgoing: Mapping[str, list[tuple[str, str | None]]],
    issues: list[ValidationIssue],
) -> None:
    """从 start 出发标记可达节点，报告悬空（不可达）节点。"""
    starts = [
        node_id for node_id, node in node_by_id.items() if node.get("type") == "start"
    ]
    if not starts:
        return
    reachable = _reachable_from(starts[0], outgoing)
    owned = _function_owned_nodes(node_by_id, outgoing)
    for node_id, node in node_by_id.items():
        if node.get("type") in _NON_EXECUTABLE:
            continue
        if node_id in owned:
            continue
        if node_id not in reachable:
            issues.append(
                ValidationIssue(
                    node_id,
                    "UNREACHABLE_NODE",
                    f"节点“{node_id}”从 start 节点不可达",
                )
            )


def _reachable_from(
    source: str, outgoing: Mapping[str, list[tuple[str, str | None]]]
) -> set[str]:
    """返回从 source 出发可达的节点集合。"""
    seen = {source}
    queue: deque[str] = deque([source])
    while queue:
        current = queue.popleft()
        for target, _label in outgoing.get(current, []):
            if target not in seen:
                seen.add(target)
                queue.append(target)
    return seen


def _can_reach(
    source: str,
    target: str,
    outgoing: Mapping[str, list[tuple[str, str | None]]],
) -> bool:
    """判断有向图中 source 是否能到达 target。"""
    return target in _reachable_from(source, outgoing)


def _validate_loop_body(
    loop_id: str,
    body_target: str,
    exit_target: str,
    outgoing: Mapping[str, list[tuple[str, str | None]]],
    incoming: Mapping[str, list[str]],
    issues: list[ValidationIssue],
    terminators: set[str],
) -> None:
    """禁止循环体内部绕过 loop 的 exit 出边直接连到循环体外部。"""
    boundary = {loop_id, exit_target}
    forward = _reachable_avoiding(body_target, boundary, outgoing)
    backward = _reverse_reachable_avoiding(loop_id, boundary, incoming)
    body_nodes = forward & backward

    reported: set[tuple[str, str]] = set()
    for node_id in sorted(body_nodes):
        for target, _label in outgoing.get(node_id, []):
            if target in body_nodes or target == loop_id or target in terminators:
                continue
            if (node_id, target) in reported:
                continue
            reported.add((node_id, target))
            issues.append(
                ValidationIssue(
                    node_id,
                    "LOOP_BODY_ESCAPE",
                    (
                        f"节点“{node_id}”位于 loop 节点“{loop_id}”的循环体内，"
                        f"不能直接连向循环体外部的节点“{target}”；"
                        f"请通过 loop 的 exit 出边退出"
                    ),
                )
            )


def _reachable_avoiding(
    start: str,
    blocked: set[str],
    outgoing: Mapping[str, list[tuple[str, str | None]]],
) -> set[str]:
    """返回从 start 出发、不经过 blocked 节点可达的节点集合。"""
    if start in blocked:
        return set()
    seen = {start}
    queue: deque[str] = deque([start])
    while queue:
        current = queue.popleft()
        for target, _label in outgoing.get(current, []):
            if target in blocked or target in seen:
                continue
            seen.add(target)
            queue.append(target)
    return seen


def _reverse_reachable_avoiding(
    start: str,
    blocked: set[str],
    incoming: Mapping[str, list[str]],
) -> set[str]:
    """返回能到达 start、且不经过 blocked 节点的节点集合。"""
    seen = {start}
    queue: deque[str] = deque([start])
    while queue:
        current = queue.popleft()
        for source in incoming.get(current, []):
            if source in blocked or source in seen:
                continue
            seen.add(source)
            queue.append(source)
    return seen
