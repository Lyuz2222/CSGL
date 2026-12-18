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
class FuncDefNode(ASTNode):
    """自定义函数定义节点。"""

    name: str
    params: tuple[str, ...] = ()


@dataclass(frozen=True)
class ReturnNode(ASTNode):
    """函数返回节点；空表达式表示 return None。"""

    expr: Expression | None = None
    expr_lines: int = 1


@dataclass(frozen=True)
class CallFuncNode(ASTNode):
    """调用自定义函数，可选接收返回值。"""

    func: str
    args: tuple[Expression, ...] = ()
    var: str | None = None
    expr_lines: int = 1


@dataclass(frozen=True)
class ForRangeNode(ASTNode):
    """range 循环节点，出边为 body/exit。"""

    var: str
    start: Expression
    end: Expression
    step: Expression | None = None
    expr_lines: int = 1


@dataclass(frozen=True)
class BreakNode(ASTNode):
    """跳出最近一层循环。"""


@dataclass(frozen=True)
class ContinueNode(ASTNode):
    """进入最近一层循环的下一次迭代。"""


@dataclass(frozen=True)
class ListCreateNode(ASTNode):
    """创建列表字面量。"""

    var: str
    items: tuple[Expression, ...] = ()
    expr_lines: int = 1


@dataclass(frozen=True)
class ListSetNode(ASTNode):
    """按下标写入列表。"""

    list_name: str
    index: Expression
    expr: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class ListLenNode(ASTNode):
    """读取列表长度。"""

    var: str
    list_name: str


@dataclass(frozen=True)
class ListPopNode(ASTNode):
    """弹出列表元素。"""

    list_name: str
    var: str | None = None
    index: Expression | None = None
    expr_lines: int = 1


@dataclass(frozen=True)
class ListSortNode(ASTNode):
    """对列表原地排序。"""

    list_name: str
    reverse: bool = False


@dataclass(frozen=True)
class ListSliceNode(ASTNode):
    """切片列表。"""

    var: str
    list_name: str
    start: Expression | None = None
    end: Expression | None = None
    expr_lines: int = 1


@dataclass(frozen=True)
class DictCreateNode(ASTNode):
    """创建字典，条目保持数组顺序。"""

    var: str
    entries: tuple[tuple[Expression, Expression], ...] = ()
    expr_lines: int = 1


@dataclass(frozen=True)
class DictSetNode(ASTNode):
    """写入字典键值。"""

    dict_name: str
    key: Expression
    value: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class DictGetNode(ASTNode):
    """读取字典键，可选默认值。"""

    var: str
    dict_name: str
    key: Expression
    default: Expression | None = None
    expr_lines: int = 1


@dataclass(frozen=True)
class DictHasNode(ASTNode):
    """判断字典是否包含键。"""

    var: str
    dict_name: str
    key: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class MathAdvancedNode(ASTNode):
    """实验性多操作数运算。"""

    var: str
    op: str
    operands: tuple[Expression, ...] = ()
    expr_lines: int = 1


@dataclass(frozen=True)
class StringOpNode(ASTNode):
    """实验性字符串运算。"""

    var: str
    op: str
    left: Expression
    right: Expression | None = None
    expr_lines: int = 1


@dataclass(frozen=True)
class TypeConvertNode(ASTNode):
    """显式类型转换。"""

    var: str
    target: str
    expr: Expression
    expr_lines: int = 1


@dataclass(frozen=True)
class AssertNode(ASTNode):
    """断言节点。"""

    cond: Expression
    message: str | None = None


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
