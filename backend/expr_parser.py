"""CSGL 节点内表达式的 Lark 解析器（L2 报错层）。

每段表达式独立解析，解析器开启 propagate_positions 以保留行号/列号；
错误统一转换为携带 node_id、expr_line、column 的中文 message。
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Any

from lark import Lark, Token, Tree
from lark.exceptions import (
    UnexpectedCharacters,
    UnexpectedEOF,
    UnexpectedInput,
    UnexpectedToken,
)

_GRAMMAR_PATH = Path(__file__).with_name("grammar.lark")
_PARSER = Lark(
    _GRAMMAR_PATH.read_text(encoding="utf-8"),
    parser="earley",
    propagate_positions=True,
    # grammar 文本保持冻结；保留运算符等匿名终结符，避免 AST 丢失 + / - 的区别。
    keep_all_tokens=True,
)


@dataclass(frozen=True)
class ExprIssue:
    """一条 L2 表达式语法错误。"""

    node_id: str
    expr_line: int
    column: int
    message: str
    code: str = "EXPR_SYNTAX"

    def as_dict(self) -> dict[str, Any]:
        """返回可 JSON 序列化的错误字典。"""
        return {
            "node_id": self.node_id,
            "code": self.code,
            "expr_line": self.expr_line,
            "column": self.column,
            "message": self.message,
        }


class ExpressionSyntaxError(ValueError):
    """表示节点内表达式无法解析。"""

    def __init__(self, issue: ExprIssue) -> None:
        self.issue = issue
        super().__init__(issue.message)


def parse_expression(source: str, node_id: str, expr_lines: int = 1) -> Tree:
    """解析单段表达式；失败时抛出携带节点定位的 ExpressionSyntaxError。"""
    try:
        return _PARSER.parse(source)
    except UnexpectedInput as exc:
        raise ExpressionSyntaxError(
            _to_issue(source, node_id, exc, expr_lines)
        ) from exc


def tree_to_dict(tree: Tree | Token) -> dict[str, Any]:
    """把 Lark 语法树（或单个 Token）转成可 JSON 序列化的嵌套字典。"""
    if isinstance(tree, Token):
        return _child_to_dict(tree)
    node: dict[str, Any] = {"rule": str(tree.data)}
    meta = tree.meta
    if not meta.empty:
        node["line"] = meta.line
        node["column"] = meta.column
        node["end_line"] = meta.end_line
        node["end_column"] = meta.end_column
    node["children"] = [_child_to_dict(child) for child in tree.children]
    return node


def _child_to_dict(child: Any) -> dict[str, Any]:
    """把语法树子节点（Tree 或 Token）转成字典。"""
    if isinstance(child, Tree):
        return tree_to_dict(child)
    if isinstance(child, Token):
        return {
            "token": child.type,
            "value": str(child),
            "line": child.line,
            "column": child.column,
        }
    return {"value": str(child)}


def _to_issue(
    source: str, node_id: str, exc: UnexpectedInput, expr_lines: int
) -> ExprIssue:
    """把 Lark 异常转换为带节点级定位的中文错误。"""
    line, column = _position(source, exc)
    expr_line = expr_lines + line - 1

    if isinstance(exc, UnexpectedCharacters):
        detail = f"出现无法识别的字符“{exc.char}”"
    elif isinstance(exc, UnexpectedEOF):
        detail = "表达式意外结束，可能缺少右括号或操作数"
    elif isinstance(exc, UnexpectedToken):
        if exc.token.type == "$END":
            detail = "表达式意外结束，可能缺少右括号或操作数"
        else:
            detail = f"符号“{exc.token}”出现在不该出现的位置"
    else:
        detail = "表达式语法错误"

    return ExprIssue(
        node_id=node_id,
        expr_line=expr_line,
        column=column,
        message=(
            f"节点 {node_id}：表达式中第 {expr_line} 行第 {column} 列语法错误：{detail}"
        ),
    )


def _position(source: str, exc: UnexpectedInput) -> tuple[int, int]:
    """取得异常的 1 起始行列号；EOF 定位到文本末尾，缺失时按出错位置推算。"""
    if not isinstance(exc, UnexpectedEOF):
        line = getattr(exc, "line", None)
        column = getattr(exc, "column", None)
        if isinstance(line, int) and isinstance(column, int):
            return max(1, line), max(1, column)

    if isinstance(exc, UnexpectedEOF):
        position = len(source)
    else:
        position = getattr(exc, "pos_in_stream", None)
        if not isinstance(position, int) or position < 0:
            position = len(source)
    prefix = source[:position]
    return prefix.count("\n") + 1, position - prefix.rfind("\n")
