"""CSGL AST 节点契约。

每个 AST 节点都携带 node_id；表达式字段是 Expression（原文 + Lark 语法树），
节点自身携带 expr_lines（表达式文本在节点内的起始行号），供 L2 定位。
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Mapping


@dataclass(frozen=True)
class ASTNode:
    """所有 AST 节点的基类，只要求全局唯一的 node_id。"""

    node_id: str


@dataclass(frozen=True)
class Expression:
    """节点内的一段已解析表达式：保留原文与 Lark 语法树。"""

    node_id: str
    source: str
    tree: Any


@dataclass(frozen=True)
class StartNode(ASTNode):
    """流程入口节点。"""


@dataclass(frozen=True)
class EndNode(ASTNode):
    """流程结束节点。"""


@dataclass(frozen=True)
class PrintNode(ASTNode):
    """输出表达式结果的节点。"""

    expr: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class AssignNode(ASTNode):
    """把表达式结果赋给变量的节点。"""

    var: str
    expr: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class IfNode(ASTNode):
    """条件分支节点，出边 label 为 true/false。"""

    cond: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class LoopNode(ASTNode):
    """循环节点，出边 label 为 body/exit。"""

    cond: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class CallNode(ASTNode):
    """函数调用节点，参数也是独立解析的表达式。"""

    func: str
    args: tuple[Expression, ...] = ()
    expr_lines: int = 1


@dataclass(frozen=True)
class InputNode(ASTNode):
    """读取用户输入并赋给变量的节点。"""

    var: str
    prompt: str


@dataclass(frozen=True)
class MathNode(ASTNode):
    """二元运算节点：var = left op right。"""

    var: str
    left: Expression
    op: str
    right: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class ListAppendNode(ASTNode):
    """向列表追加元素的节点。"""

    list_name: str
    value: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class ListGetNode(ASTNode):
    """按下标读取列表元素并赋给变量的节点。"""

    var: str
    list_name: str
    index: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class CommentNode(ASTNode):
    """不参与执行的注释节点。"""

    text: str


@dataclass(frozen=True)
class ASTEdge:
    """AST 中的一条有向边。"""

    source: str
    target: str
    label: str | None = None


@dataclass(frozen=True)
class Program:
    """一个完整的 CSGL 程序（单入口的有向图）。"""

    entry: str
    nodes: Mapping[str, ASTNode]
    edges: tuple[ASTEdge, ...]

    def outgoing(self, node_id: str) -> tuple[ASTEdge, ...]:
        """返回指定节点的出边（保持确定性顺序）。"""
        return tuple(edge for edge in self.edges if edge.source == node_id)
