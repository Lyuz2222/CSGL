"""CSGL AST -> 确定性 Python 代码 + source_map。

采用 Visitor 模式按节点类型分派；所有代码行统一经过 emit() 输出，
因此 source_map 的条目数必然等于生成代码的总行数。
"""

from __future__ import annotations

import json
import keyword
from collections import deque
from dataclasses import dataclass
from typing import Any

from backend.ast_nodes import (
    ASTEdge,
    ASTNode,
    AssignNode,
    CallNode,
    CommentNode,
    EndNode,
    Expression,
    IfNode,
    InputNode,
    ListAppendNode,
    ListGetNode,
    LoopNode,
    MathNode,
    PrintNode,
    Program,
    StartNode,
)

_INDENT_UNIT = "    "
_BRANCH_ORDER = {"true": 0, "false": 1, "body": 0, "exit": 1}


class CodegenError(ValueError):
    """表示 AST 无法生成合法 Python。"""


@dataclass(frozen=True)
class GeneratedCode:
    """代码生成结果：Python 源码与 1 起始行号到节点 id 的映射。"""

    code: str
    source_map: dict[int, str]


def generate(program: Program) -> GeneratedCode:
    """按确定性顺序生成 Python 代码与 source_map。"""
    return CodeGenerator(program).generate()


class CodeGenerator:
    """把 CSGL AST 生成为结构化 Python 代码。"""

    def __init__(self, program: Program) -> None:
        self.program = program
        self._lines: list[str] = []
        self._source_map: dict[int, str] = {}
        self._indent_level = 0
        self._stack: set[str] = set()
        self._statement_count = 0

    def generate(self) -> GeneratedCode:
        """从入口节点生成完整代码。"""
        self._emit_from(self.program.entry, frozenset())
        code = "\n".join(self._lines)
        if code:
            code += "\n"
        # R3：映射条数必须等于生成行数。
        assert len(self._source_map) == len(self._lines)
        return GeneratedCode(code=code, source_map=dict(self._source_map))

    def emit(self, line_text: str, node_id: str, *, statement: bool = True) -> None:
        """统一输出一行代码并登记 source_map。"""
        line = f"{_INDENT_UNIT * self._indent_level}{line_text}"
        self._lines.append(line)
        self._source_map[len(self._lines)] = node_id
        if statement:
            self._statement_count += 1

    def visit(self, node: ASTNode, stop: frozenset[str]) -> None:
        """按节点类型分派到对应 visit 方法。"""
        method = getattr(self, f"visit_{type(node).__name__}", None)
        if method is None:
            raise CodegenError(f"不支持的 AST 节点类型：{type(node).__name__}")
        method(node, stop)

    def visit_StartNode(self, node: StartNode, stop: frozenset[str]) -> None:
        """start 节点不产生语句，直接进入后继。"""
        self._follow(node.node_id, stop)

    def visit_EndNode(self, node: EndNode, stop: frozenset[str]) -> None:
        """end 节点终止当前路径。"""
        return

    def visit_PrintNode(self, node: PrintNode, stop: frozenset[str]) -> None:
        """print 节点生成 print(expr)。"""
        self.emit(f"print({self._expr(node.expr)})", node.node_id)
        self._follow(node.node_id, stop)

    def visit_AssignNode(self, node: AssignNode, stop: frozenset[str]) -> None:
        """assign 节点生成 var = expr。"""
        self.emit(f"{self._var(node.var)} = {self._expr(node.expr)}", node.node_id)
        self._follow(node.node_id, stop)

    def visit_IfNode(self, node: IfNode, stop: frozenset[str]) -> None:
        """if 节点生成 if/else，并在汇合点之后继续生成。"""
        true_target = self._target(node.node_id, "true")
        false_target = self._target(node.node_id, "false")
        join = self._find_join(true_target, false_target)
        branch_stop = stop | ({join} if join is not None else frozenset())

        self.emit(f"if {self._expr(node.cond)}:", node.node_id)
        self._indent_level += 1
        if self._emit_from(true_target, branch_stop) == 0:
            self.emit("pass", node.node_id)
        self._indent_level -= 1

        self.emit("else:", node.node_id)
        self._indent_level += 1
        if self._emit_from(false_target, branch_stop) == 0:
            self.emit("pass", node.node_id)
        self._indent_level -= 1

        if join is not None and join not in stop:
            self._emit_from(join, stop)

    def visit_LoopNode(self, node: LoopNode, stop: frozenset[str]) -> None:
        """loop 节点生成 while，body 回到自身即结束循环体。"""
        body_target = self._target(node.node_id, "body")
        exit_target = self._target(node.node_id, "exit")

        self.emit(f"while {self._expr(node.cond)}:", node.node_id)
        self._indent_level += 1
        body_stop = stop | {node.node_id}
        if self._emit_from(body_target, body_stop) == 0:
            self.emit("pass", node.node_id)
        self._indent_level -= 1

        self._emit_from(exit_target, stop)

    def visit_CallNode(self, node: CallNode, stop: frozenset[str]) -> None:
        """call 节点生成函数调用语句。"""
        args = ", ".join(self._expr(arg) for arg in node.args)
        self.emit(f"{self._func(node.func)}({args})", node.node_id)
        self._follow(node.node_id, stop)

    def visit_InputNode(self, node: InputNode, stop: frozenset[str]) -> None:
        """input 节点生成 var = input("prompt")。"""
        self.emit(
            f"{self._var(node.var)} = input({self._string(node.prompt)})",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_MathNode(self, node: MathNode, stop: frozenset[str]) -> None:
        """math 节点生成带括号的二元运算。"""
        if node.op not in {"+", "-", "*", "/", "%"}:
            raise CodegenError(f"不支持的运算符“{node.op}”")
        self.emit(
            f"{self._var(node.var)} = ({self._expr(node.left)}) "
            f"{node.op} ({self._expr(node.right)})",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_ListAppendNode(self, node: ListAppendNode, stop: frozenset[str]) -> None:
        """list_append 节点生成 list_name.append(value)。"""
        self.emit(
            f"{self._var(node.list_name)}.append({self._expr(node.value)})",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_ListGetNode(self, node: ListGetNode, stop: frozenset[str]) -> None:
        """list_get 节点生成 var = list_name[index]。"""
        self.emit(
            f"{self._var(node.var)} = {self._var(node.list_name)}"
            f"[{self._expr(node.index)}]",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_CommentNode(self, node: CommentNode, stop: frozenset[str]) -> None:
        """comment 节点生成单行 Python 注释，不计入语句数。"""
        text = " ".join(node.text.splitlines())
        self.emit(f"# {text}", node.node_id, statement=False)
        self._follow(node.node_id, stop)

    def _emit_from(self, node_id: str | None, stop: frozenset[str]) -> int:
        """从 node_id 生成代码，返回新增语句行数。"""
        if node_id is None or node_id in stop or node_id in self._stack:
            return 0
        node = self.program.nodes.get(node_id)
        if node is None:
            raise CodegenError(f"边指向不存在的节点“{node_id}”")

        before = self._statement_count
        self._stack.add(node_id)
        try:
            self.visit(node, stop)
        finally:
            self._stack.remove(node_id)
        return self._statement_count - before

    def _follow(self, node_id: str, stop: frozenset[str]) -> None:
        """沿唯一出边继续生成。"""
        targets = [edge.target for edge in self._successors(node_id)]
        if not targets:
            return
        if len(targets) > 1:
            raise CodegenError(
                f"节点“{node_id}”有多条出边，但不是 if/loop 节点"
            )
        self._emit_from(targets[0], stop)

    def _successors(self, node_id: str) -> tuple[ASTEdge, ...]:
        """按分支语义与目标 id 返回确定性排序的出边。"""
        edges = [edge for edge in self.program.edges if edge.source == node_id]
        return tuple(
            sorted(
                edges,
                key=lambda edge: (
                    _BRANCH_ORDER.get(edge.label or "", 2),
                    edge.target,
                ),
            )
        )

    def _target(self, node_id: str, label: str) -> str:
        """取得指定分支标记的唯一目标节点。"""
        targets = [
            edge.target
            for edge in self.program.edges
            if edge.source == node_id and edge.label == label
        ]
        if len(targets) != 1:
            raise CodegenError(
                f"节点“{node_id}”缺少唯一的 {label} 分支"
            )
        return targets[0]

    def _find_join(self, first: str, second: str) -> str | None:
        """求两个分支最近的公共可达节点，用于避免重复生成汇合尾部。"""
        if first == second:
            return first
        first_dist = self._distances(first)
        second_dist = self._distances(second)
        common = set(first_dist) & set(second_dist)
        if not common:
            return None
        return min(
            common,
            key=lambda node_id: (
                max(first_dist[node_id], second_dist[node_id]),
                first_dist[node_id] + second_dist[node_id],
                node_id,
            ),
        )

    def _distances(self, start: str) -> dict[str, int]:
        """从 start 出发的确定性 BFS 距离表。"""
        distances = {start: 0}
        queue: deque[str] = deque([start])
        while queue:
            current = queue.popleft()
            for edge in self._successors(current):
                if edge.target not in distances:
                    distances[edge.target] = distances[current] + 1
                    queue.append(edge.target)
        return distances

    def _expr(self, expression: Expression) -> str:
        """把已校验的表达式原文规范化为单行 Python 表达式。"""
        return _collapse_whitespace(expression.source)

    def _var(self, name: str) -> str:
        """校验变量名可安全用于 Python 赋值。"""
        if not name.isidentifier() or keyword.iskeyword(name):
            raise CodegenError(f"变量名“{name}”不是合法的 Python 标识符")
        return name

    def _func(self, name: str) -> str:
        """校验函数名可安全用于 Python 调用。"""
        if not name.isidentifier() or keyword.iskeyword(name):
            raise CodegenError(f"函数名“{name}”不是合法的 Python 标识符")
        return name

    def _string(self, value: str) -> str:
        """把普通字符串转成安全的 Python 字符串字面量。"""
        return json.dumps(value, ensure_ascii=False)


def _collapse_whitespace(source: str) -> str:
    """压缩字符串字面量之外的空白，保持表达式单行且不改变字符串内容。"""
    result: list[str] = []
    in_string = False
    for char in source:
        if char == '"':
            in_string = not in_string
            result.append(char)
        elif char in " \t\r\n" and not in_string:
            if result and result[-1] != " ":
                result.append(" ")
        else:
            result.append(char)
    return "".join(result).strip()
