"""把流程字典构建为携带 node_id 的 CSGL AST。"""

from __future__ import annotations

from dataclasses import fields
from typing import Any, Mapping, Sequence

from backend.ast_nodes import (
    ASTEdge,
    ASTNode,
    AssignNode,
    AssertNode,
    BreakNode,
    CallFuncNode,
    CallNode,
    CommentNode,
    ContinueNode,
    DictCreateNode,
    DictGetNode,
    DictHasNode,
    DictSetNode,
    EndNode,
    Expression,
    ForRangeNode,
    FuncDefNode,
    IfNode,
    InputNode,
    ListAppendNode,
    ListCreateNode,
    ListGetNode,
    ListLenNode,
    ListPopNode,
    ListSetNode,
    ListSliceNode,
    ListSortNode,
    LoopNode,
    MathAdvancedNode,
    MathNode,
    PrintNode,
    Program,
    ReturnNode,
    StartNode,
    StringOpNode,
    TypeConvertNode,
)
from backend.expr_parser import parse_expression, tree_to_dict
from backend.flow_validator import ValidationIssue, validate_flow


class FlowValidationError(ValueError):
    """表示流程未通过 L1 校验。"""

    def __init__(self, issues: Sequence[ValidationIssue]) -> None:
        self.issues: tuple[ValidationIssue, ...] = tuple(issues)
        detail = "；".join(f"[{issue.code}] {issue.message}" for issue in self.issues)
        super().__init__(f"流程校验失败：{detail}")


def build_ast(flow: Mapping[str, Any]) -> Program:
    """校验流程并构建 AST；L1 失败抛 FlowValidationError，L2 失败抛 ExpressionSyntaxError。"""
    issues = validate_flow(flow)
    if issues:
        raise FlowValidationError(issues)

    raw_nodes = {str(node["id"]): node for node in flow.get("nodes", [])}
    nodes: dict[str, ASTNode] = {
        node_id: _build_node(raw_nodes[node_id]) for node_id in sorted(raw_nodes)
    }
    edges = tuple(
        sorted(
            (
                ASTEdge(str(edge["from"]), str(edge["to"]), edge.get("label"))
                for edge in flow.get("edges", [])
            ),
            key=lambda edge: (edge.source, edge.target, edge.label or ""),
        )
    )
    entry = next(
        node_id for node_id, node in nodes.items() if isinstance(node, StartNode)
    )
    return Program(entry=entry, nodes=nodes, edges=edges)


def ast_to_dict(program: Program) -> dict[str, Any]:
    """把 AST 转成可 JSON 序列化的字典，便于打印和断言。"""
    node_items: list[dict[str, Any]] = []
    for node_id in sorted(program.nodes):
        node = program.nodes[node_id]
        item: dict[str, Any] = {"node_id": node.node_id, "kind": type(node).__name__}
        for field_info in fields(node):
            if field_info.name == "node_id":
                continue
            value = getattr(node, field_info.name)
            item[field_info.name] = _to_jsonable(value)
        node_items.append(item)
    return {
        "entry": program.entry,
        "nodes": node_items,
        "edges": [
            {"from": edge.source, "to": edge.target, "label": edge.label}
            for edge in program.edges
        ],
    }


def _build_node(raw: Mapping[str, Any]) -> ASTNode:
    """按节点类型构造对应的 AST 节点。"""
    node_id = str(raw["id"])
    node_type = str(raw["type"])
    expr_lines = int(raw.get("expr_lines", 1))

    if node_type == "start":
        return StartNode(node_id)
    if node_type == "end":
        return EndNode(node_id)
    if node_type == "print":
        return PrintNode(
            node_id,
            expr=_parse_expr(node_id, str(raw["expr"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "assign":
        return AssignNode(
            node_id,
            var=str(raw["var"]),
            expr=_parse_expr(node_id, str(raw["expr"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "if":
        return IfNode(
            node_id,
            cond=_parse_expr(node_id, str(raw["cond"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "loop":
        return LoopNode(
            node_id,
            cond=_parse_expr(node_id, str(raw["cond"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "call":
        args = tuple(
            _parse_expr(node_id, str(arg), expr_lines)
            for arg in raw.get("args", [])
        )
        return CallNode(
            node_id,
            func=str(raw["func"]),
            args=args,
            expr_lines=expr_lines,
        )
    if node_type == "func_def":
        return FuncDefNode(
            node_id,
            name=str(raw["name"]),
            params=tuple(str(item) for item in raw.get("params", [])),
        )
    if node_type == "return":
        return ReturnNode(
            node_id,
            expr=_optional_expr(node_id, raw, "expr", expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "call_func":
        return CallFuncNode(
            node_id,
            func=str(raw["func"]),
            args=tuple(
                _parse_expr(node_id, str(arg), expr_lines)
                for arg in raw.get("args", [])
            ),
            var=str(raw["var"]) if raw.get("var") else None,
            expr_lines=expr_lines,
        )
    if node_type == "for_range":
        return ForRangeNode(
            node_id,
            var=str(raw["var"]),
            start=_parse_expr(node_id, str(raw["start"]), expr_lines),
            end=_parse_expr(node_id, str(raw["end"]), expr_lines),
            step=_optional_expr(node_id, raw, "step", expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "break_node":
        return BreakNode(node_id)
    if node_type == "continue_node":
        return ContinueNode(node_id)
    if node_type == "list_create":
        return ListCreateNode(
            node_id,
            var=str(raw["var"]),
            items=tuple(
                _parse_expr(node_id, str(item), expr_lines)
                for item in raw.get("items", [])
            ),
            expr_lines=expr_lines,
        )
    if node_type == "list_set":
        return ListSetNode(
            node_id,
            list_name=str(raw["list_name"]),
            index=_parse_expr(node_id, str(raw["index"]), expr_lines),
            expr=_parse_expr(node_id, str(raw["expr"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "list_len":
        return ListLenNode(
            node_id,
            var=str(raw["var"]),
            list_name=str(raw["list_name"]),
        )
    if node_type == "list_pop":
        return ListPopNode(
            node_id,
            list_name=str(raw["list_name"]),
            var=str(raw["var"]) if raw.get("var") else None,
            index=_optional_expr(node_id, raw, "index", expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "list_sort":
        return ListSortNode(
            node_id,
            list_name=str(raw["list_name"]),
            reverse=bool(raw.get("reverse", False)),
        )
    if node_type == "list_slice":
        return ListSliceNode(
            node_id,
            var=str(raw["var"]),
            list_name=str(raw["list_name"]),
            start=_optional_expr(node_id, raw, "start", expr_lines),
            end=_optional_expr(node_id, raw, "end", expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "dict_create":
        entries = tuple(
            (
                _parse_expr(node_id, str(entry["key_expr"]), expr_lines),
                _parse_expr(node_id, str(entry["value_expr"]), expr_lines),
            )
            for entry in raw.get("entries", [])
        )
        return DictCreateNode(
            node_id,
            var=str(raw["var"]),
            entries=entries,
            expr_lines=expr_lines,
        )
    if node_type == "dict_set":
        return DictSetNode(
            node_id,
            dict_name=str(raw["dict_name"]),
            key=_parse_expr(node_id, str(raw["key_expr"]), expr_lines),
            value=_parse_expr(node_id, str(raw["value_expr"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "dict_get":
        return DictGetNode(
            node_id,
            var=str(raw["var"]),
            dict_name=str(raw["dict_name"]),
            key=_parse_expr(node_id, str(raw["key_expr"]), expr_lines),
            default=_optional_expr(node_id, raw, "default", expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "dict_has":
        return DictHasNode(
            node_id,
            var=str(raw["var"]),
            dict_name=str(raw["dict_name"]),
            key=_parse_expr(node_id, str(raw["key_expr"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "math_advanced":
        return MathAdvancedNode(
            node_id,
            var=str(raw["var"]),
            op=str(raw["op"]),
            operands=tuple(
                _parse_expr(node_id, str(item), expr_lines)
                for item in raw.get("operands", [])
            ),
            expr_lines=expr_lines,
        )
    if node_type == "string_op":
        return StringOpNode(
            node_id,
            var=str(raw["var"]),
            op=str(raw["op"]),
            left=_parse_expr(node_id, str(raw["left"]), expr_lines),
            right=_optional_expr(node_id, raw, "right", expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "type_convert":
        return TypeConvertNode(
            node_id,
            var=str(raw["var"]),
            target=str(raw["target"]),
            expr=_parse_expr(node_id, str(raw["expr"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "assert_node":
        message = raw.get("message")
        return AssertNode(
            node_id,
            cond=_parse_expr(node_id, str(raw["cond"]), expr_lines),
            message=str(message) if message else None,
        )
    if node_type == "input":
        return InputNode(node_id, var=str(raw["var"]), prompt=str(raw["prompt"]))
    if node_type == "math":
        return MathNode(
            node_id,
            var=str(raw["var"]),
            left=_parse_expr(node_id, str(raw["left"]), expr_lines),
            op=str(raw["op"]),
            right=_parse_expr(node_id, str(raw["right"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "list_append":
        return ListAppendNode(
            node_id,
            list_name=str(raw["list_name"]),
            value=_parse_expr(node_id, str(raw["value"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "list_get":
        return ListGetNode(
            node_id,
            var=str(raw["var"]),
            list_name=str(raw["list_name"]),
            index=_parse_expr(node_id, str(raw["index"]), expr_lines),
            expr_lines=expr_lines,
        )
    if node_type == "comment":
        return CommentNode(node_id, text=str(raw["text"]))
    raise ValueError(f"节点“{node_id}”的类型“{node_type}”未知")


def _optional_expr(
    node_id: str,
    raw: Mapping[str, Any],
    field: str,
    expr_lines: int,
) -> Expression | None:
    """解析可选表达式字段；缺失或空白时返回 None。"""
    value = raw.get(field)
    if value is None or (isinstance(value, str) and not value.strip()):
        return None
    return _parse_expr(node_id, str(value), expr_lines)


def _parse_expr(node_id: str, source: str, expr_lines: int) -> Expression:
    """解析节点内的一段表达式文本并包装为 Expression。"""
    tree = parse_expression(source, node_id=node_id, expr_lines=expr_lines)
    return Expression(node_id=node_id, source=source, tree=tree)


def _to_jsonable(value: Any) -> Any:
    """把 Expression / tuple 等 AST 字段转成可 JSON 序列化的值。"""
    if isinstance(value, Expression):
        return {
            "node_id": value.node_id,
            "source": value.source,
            "tree": tree_to_dict(value.tree),
        }
    if isinstance(value, tuple):
        return [_to_jsonable(item) for item in value]
    return value
