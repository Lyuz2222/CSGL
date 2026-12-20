"""CSGL 与 Gral 的保守适配层。

只导出可无损映射的 CSGL 子集，并且只导入本适配器生成的往返格式。
拿到正式 Gral 规范的新细节时，只需改这一个文件。
"""

from __future__ import annotations

import heapq
import keyword
import re
from typing import Any, Iterable, Mapping

from lark import Token, Tree

from backend.expr_parser import ExpressionSyntaxError, parse_expression

ROUNDTRIP_HEADER = "// CSGL-GRAL v1"
SUPPORTED_TYPES = frozenset({"start", "end", "assign", "print", "input", "if"})
_GRAL_RESERVED = frozenset(
    {
        "var", "if", "else", "loop", "true", "false", "func", "return",
        "end", "in_int", "in_char", "out_int", "out_char",
        "create_node", "create_side", "remove_side", "next", "stmt",
        "for", "while", "int", "char", "void", "bool", "class", "new", "delete",
    }
)
_INT32_MAX = 2_147_483_647
_UNARY_MINUS = re.compile(r"(^|[\(\+\-\*/<>=!&|,]\s*)-\s*\d")


def _error(message: str, **extra: Any) -> dict[str, Any]:
    """构造结构化错误。"""
    return {"ok": False, "error": message, **extra}


def _walk(tree: Tree | Token) -> Iterable[Tree | Token]:
    """深度优先遍历 Lark 树。"""
    yield tree
    if isinstance(tree, Tree):
        for child in tree.children:
            yield from _walk(child)


def _convert_expression(source: str, node_id: str) -> tuple[str | None, str | None]:
    """把 CSGL 表达式转成 Gral/C++ 风格；失败返回 (None, 错误)。"""
    if _UNARY_MINUS.search(source):
        return None, f"节点“{node_id}”不支持一元负号，请改用 0 - n 或非负字面量"

    try:
        tree = parse_expression(source, node_id=node_id)
    except ExpressionSyntaxError as exc:
        return None, exc.issue.message

    for item in _walk(tree):
        if isinstance(item, Token) and item.type == "STRING":
            return None, f"节点“{node_id}”的字符串表达式暂不支持导出到 Gral"
        if isinstance(item, Token) and item.type == "NUMBER":
            if "." in str(item):
                return None, f"节点“{node_id}”仅支持整数表达式"
            if int(str(item)) > _INT32_MAX:
                return None, f"节点“{node_id}”的字面量超过 INT32_MAX"
        if isinstance(item, Tree) and item.data == "func_call":
            return None, f"节点“{node_id}”的函数调用暂不支持导出到 Gral"

    for match in re.finditer(
        r"[A-Za-z_\u4e00-\u9fff][A-Za-z0-9_\u4e00-\u9fff]*", source
    ):
        name = match.group(0)
        if name in {"and", "or", "not", "True", "False"}:
            continue
        if (
            not name.isascii()
            or not name.isidentifier()
            or keyword.iskeyword(name)
            or name in _GRAL_RESERVED
        ):
            return None, f"节点“{node_id}”的变量名“{name}”不是可用的 Gral 标识符"

    converted = re.sub(r"\bTrue\b", "true", source)
    converted = re.sub(r"\bFalse\b", "false", converted)
    converted = re.sub(r"\band\b", "&&", converted)
    converted = re.sub(r"\bor\b", "||", converted)
    converted = re.sub(r"\bnot\b", "!", converted)
    return converted.strip(), None


def _is_boolean_expression(source: str) -> bool:
    """粗略判断表达式是否为 BOOL（比较/逻辑/布尔字面量）。"""
    return bool(
        re.search(
            r"(==|!=|>=|<=|>|<)|\band\b|\bor\b|\bnot\b|\bTrue\b|\bFalse\b",
            source,
        )
    )


def _check_variable(name: str) -> str | None:
    """校验 Gral 变量名，合法返回 None，否则返回错误。"""
    if not name.isascii() or not name.isidentifier():
        return f"变量名“{name}”不是 ASCII 合法标识符"
    if keyword.iskeyword(name) or name in _GRAL_RESERVED:
        return f"变量名“{name}”与 Gral 保留字冲突"
    return None


def _topological_order(
    nodes: list[Mapping[str, Any]],
    edges: list[Mapping[str, Any]],
    outgoing: Mapping[str, list[str]],
) -> list[str]:
    """Kahn 拓扑排序，同层按节点 id 字典序；有环时返回空列表。"""
    ids = sorted(str(node.get("id", "")) for node in nodes)
    indegree = {node_id: 0 for node_id in ids}
    for target in outgoing.values():
        for node_id in target:
            indegree[node_id] += 1
    queue = [node_id for node_id in ids if indegree[node_id] == 0]
    heapq.heapify(queue)
    order: list[str] = []
    while queue:
        current = heapq.heappop(queue)
        order.append(current)
        for target in sorted(outgoing.get(current, [])):
            indegree[target] -= 1
            if indegree[target] == 0:
                heapq.heappush(queue, target)
    return order if len(order) == len(ids) else []


def export_gral(snack_payload: Mapping[str, Any]) -> dict[str, Any]:
    """把可无损映射的 CSGL 子集导出为 Gral 文本。"""
    nodes = list(snack_payload.get("nodes", []))
    edges = list(snack_payload.get("edges", []))
    by_id = {str(node.get("id", "")): node for node in nodes}

    if len(by_id) != len(nodes) or any(not node_id for node_id in by_id):
        return _error("节点 id 必须唯一且非空")

    unsupported = sorted(
        {
            str(node.get("type"))
            for node in nodes
            if node.get("type") not in SUPPORTED_TYPES
        }
    )
    if unsupported:
        return _error(
            f"Gral 适配器暂不支持节点：{', '.join(unsupported)}",
            unsupported_nodes=unsupported,
        )

    starts = [node_id for node_id, node in by_id.items() if node.get("type") == "start"]
    ends = [node_id for node_id, node in by_id.items() if node.get("type") == "end"]
    if len(starts) != 1 or len(ends) != 1:
        return _error("导出到 Gral 需要恰好一个 start 和一个 end 节点")

    outgoing: dict[str, list[str]] = {node_id: [] for node_id in by_id}
    incoming: dict[str, list[str]] = {node_id: [] for node_id in by_id}
    for edge in edges:
        source = str(edge.get("from", ""))
        target = str(edge.get("to", ""))
        if source not in by_id or target not in by_id:
            return _error(f"边指向不存在的节点：{source} -> {target}")
        outgoing[source].append(target)
        incoming[target].append(source)

    for node_id, node in by_id.items():
        node_type = node.get("type")
        targets = outgoing[node_id]
        if node_type == "end":
            if targets:
                return _error(f"end 节点“{node_id}”不允许有出边")
        elif node_type == "if":
            labels = [
                edge.get("label")
                for edge in edges
                if str(edge.get("from", "")) == node_id
            ]
            if sorted(labels) != ["false", "true"]:
                return _error(f"if 节点“{node_id}”必须恰有 true/false 两条出边")
        elif len(targets) != 1:
            return _error(f"节点“{node_id}”必须恰有一条出边")

    order = _topological_order(nodes, edges, outgoing)
    if not order:
        return _error("流程存在环或无法进行拓扑排序")
    reachable = {starts[0]}
    queue = [starts[0]]
    while queue:
        current = queue.pop(0)
        for target in outgoing[current]:
            if target not in reachable:
                reachable.add(target)
                queue.append(target)
    if reachable != set(by_id):
        missing = sorted(set(by_id) - reachable)
        return _error(f"存在从 start 不可达的节点：{', '.join(missing)}")

    numbers = {node_id: index + 1 for index, node_id in enumerate(order)}
    declared: set[str] = set()
    used: set[str] = set()
    warnings: list[str] = []
    statements: dict[str, str] = {}
    next_lines: dict[str, str] = {}

    for node_id in order:
        node = by_id[node_id]
        node_type = node.get("type")
        if node_type in {"assign", "input"}:
            declared.add(str(node.get("var", "")))

        if node_type in {"assign", "print", "if"}:
            source = str(
                node.get("cond", "") if node_type == "if" else node.get("expr", "")
            )
            if node_type == "if" and not _is_boolean_expression(source):
                return _error(f"if 节点“{node_id}”的条件必须是 BOOL 表达式")
            if node_type in {"assign", "print"} and _is_boolean_expression(source):
                return _error(
                    f"节点“{node_id}”的 BOOL 表达式暂不支持，Gral 变量仅支持 INT"
                )
            converted, error = _convert_expression(source, node_id)
            if error:
                return _error(error)
            for match in re.finditer(r"[A-Za-z_][A-Za-z0-9_]*", converted or ""):
                if match.group(0) not in {"true", "false"}:
                    used.add(match.group(0))
            if node_type == "assign":
                statements[node_id] = f"{node.get('var')} = {converted}"
            elif node_type == "print":
                statements[node_id] = f"out_int({converted})"
            else:
                true_target = _branch_target(edges, node_id, "true")
                false_target = _branch_target(edges, node_id, "false")
                next_lines[node_id] = (
                    f"next({numbers[node_id]}, {converted} ? "
                    f"{numbers[true_target]} : {numbers[false_target]})"
                )
        elif node_type == "input":
            statements[node_id] = f"in_int({node.get('var')})"
            warnings.append("输入节点的提示语在 Gral 中不支持，已忽略")
        elif node_type == "end":
            statements[node_id] = "end()"

        # start / if 没有 stmt；普通节点和 start 需要 next。
        if node_type not in {"if", "end"}:
            next_lines[node_id] = (
                f"next({numbers[node_id]}, {numbers[outgoing[node_id][0]]})"
            )

    for name in sorted(declared):
        error = _check_variable(name)
        if error:
            return _error(error)
    undeclared = sorted(used - declared)
    if undeclared:
        return _error(f"表达式使用了未初始化变量：{', '.join(undeclared)}")

    lines = [ROUNDTRIP_HEADER, f"create_node({len(order)})"]
    lines.extend(f"var {name} = 0" for name in sorted(declared))
    for node_id in order:
        number = numbers[node_id]
        if node_id in statements:
            lines.append(f'stmt({number}, "{statements[node_id]}")')
        if node_id in next_lines:
            lines.append(next_lines[node_id])

    return {
        "ok": True,
        "gral": "\n".join(lines) + "\n",
        "warnings": sorted(set(warnings)),
        "unsupported": [],
    }


def _branch_target(
    edges: list[Mapping[str, Any]], node_id: str, label: str
) -> str:
    """取得 if 节点指定标签的目标 id。"""
    for edge in edges:
        if str(edge.get("from", "")) == node_id and edge.get("label") == label:
            return str(edge.get("to", ""))
    raise ValueError(f"if 节点“{node_id}”缺少 {label} 分支")


def _c_to_csgl(expression: str) -> str:
    """把导出的 C++ 风格表达式还原为 CSGL 风格。"""
    result = expression.replace("&&", " and ").replace("||", " or ")
    result = re.sub(r"!(?!=)", " not ", result)
    result = re.sub(r"\btrue\b", "True", result)
    result = re.sub(r"\bfalse\b", "False", result)
    return " ".join(result.split())


_STMT_RE = re.compile(r'^stmt\((\d+), "(.*)"\)$')
_NEXT_RE = re.compile(r"^next\((\d+), (\d+)\)$")
_NEXT_IF_RE = re.compile(r"^next\((\d+), (.+) \? (\d+) : (\d+)\)$")
_ASSIGN_RE = re.compile(r"^([A-Za-z_][A-Za-z0-9_]*) = (.+)$")
_PRINT_RE = re.compile(r"^out_int\((.+)\)$")
_INPUT_RE = re.compile(r"^in_int\(([A-Za-z_][A-Za-z0-9_]*)\)$")


def import_gral(text: str) -> dict[str, Any]:
    """只解析本适配器生成的 ``// CSGL-GRAL v1`` 往返格式。"""
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    if not lines or lines[0] != ROUNDTRIP_HEADER:
        if any(line.startswith("create_node(") for line in lines):
            return _error(
                "暂不支持直接导入完整 Graly 源码，请使用 CSGL 导出的 .gral 往返"
            )
        return _error("无法识别的 .gral 格式，请提供格式样例")

    count: int | None = None
    statements: dict[int, str] = {}
    nexts: dict[int, str] = {}
    for line in lines[1:]:
        if line.startswith("//") or line.startswith("var "):
            continue
        if line.startswith("create_node("):
            match = re.fullmatch(r"create_node\((\d+)\)", line)
            if not match:
                return _error("create_node 行格式不正确")
            count = int(match.group(1))
        elif line.startswith("stmt("):
            match = _STMT_RE.match(line)
            if not match:
                return _error("stmt 行格式不正确")
            statements[int(match.group(1))] = match.group(2)
        elif line.startswith("next("):
            match = _NEXT_IF_RE.match(line) or _NEXT_RE.match(line)
            if not match:
                return _error("next 行格式不正确")
            nexts[int(match.group(1))] = line[len(f"next({match.group(1)}, ") : -1]

    if count is None or count < 1:
        return _error("缺少 create_node(N)")
    if any(node_id < 1 or node_id > count for node_id in statements):
        return _error("stmt 引用了不存在的节点")
    if any(node_id < 1 or node_id > count for node_id in nexts):
        return _error("next 引用了不存在的节点")

    incoming: dict[int, int] = {node_id: 0 for node_id in range(1, count + 1)}
    targets_by_id: dict[int, list[int]] = {}
    for node_id, raw in nexts.items():
        try:
            targets = _next_targets(raw)
        except ValueError as exc:
            return _error(str(exc))
        targets_by_id[node_id] = targets
        for target in targets:
            if target not in incoming:
                return _error(f"next 指向不存在的节点：{target}")
            incoming[target] += 1

    nodes: list[dict[str, Any]] = []
    edges: list[dict[str, Any]] = []
    for node_id in range(1, count + 1):
        has_statement = node_id in statements
        statement = statements.get(node_id, "")
        raw_next = nexts.get(node_id)
        base = {"id": f"n{node_id}", "x": 80, "y": 80 + (node_id - 1) * 120}
        if node_id == 1 and not has_statement and incoming[node_id] == 0:
            if not raw_next:
                return _error("start 节点缺少 next")
            nodes.append({**base, "type": "start"})
        elif statement == "end()":
            if raw_next:
                return _error("end 节点不应有 next")
            nodes.append({**base, "type": "end"})
        elif not has_statement and raw_next and " ? " in raw_next:
            match = _NEXT_IF_RE.match(f"next({node_id}, {raw_next})")
            if not match:
                return _error(f"节点 {node_id} 的条件表达式无法还原")
            nodes.append(
                {
                    **base,
                    "type": "if",
                    "cond": _c_to_csgl(match.group(2)),
                }
            )
        elif not has_statement:
            return _error(f"节点 {node_id} 缺少 stmt")
        elif _INPUT_RE.match(statement):
            nodes.append(
                {
                    **base,
                    "type": "input",
                    "var": _INPUT_RE.match(statement).group(1),
                    "prompt": "",
                }
            )
        elif _PRINT_RE.match(statement):
            nodes.append(
                {
                    **base,
                    "type": "print",
                    "expr": _c_to_csgl(_PRINT_RE.match(statement).group(1)),
                }
            )
        elif _ASSIGN_RE.match(statement):
            match = _ASSIGN_RE.match(statement)
            nodes.append(
                {
                    **base,
                    "type": "assign",
                    "var": match.group(1),
                    "expr": _c_to_csgl(match.group(2)),
                }
            )
        else:
            return _error(f"节点 {node_id} 的语句无法还原：{statement}")

        if raw_next:
            targets = targets_by_id[node_id]
            if " ? " in raw_next:
                if nodes[-1]["type"] != "if":
                    return _error("只有 if 节点可以使用三元 next")
                edges.append({"from": f"n{node_id}", "to": f"n{targets[0]}", "label": "true"})
                edges.append({"from": f"n{node_id}", "to": f"n{targets[1]}", "label": "false"})
            else:
                edges.append({"from": f"n{node_id}", "to": f"n{targets[0]}"})

    return {"ok": True, "flow": {"version": "0.1", "nodes": nodes, "edges": edges}}


def _next_targets(raw: str) -> list[int]:
    """从 next 的第二个参数中提取目标节点编号。"""
    if " ? " in raw:
        match = re.fullmatch(r".+ \? (\d+) : (\d+)", raw)
        if not match:
            raise ValueError(f"无法解析 next 表达式：{raw}")
        return [int(match.group(1)), int(match.group(2))]
    return [int(raw)]
