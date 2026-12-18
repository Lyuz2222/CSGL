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
        """先按名字生成函数定义，再生成主流程。"""
        self._emit_functions()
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

    def _emit_functions(self) -> None:
        """按函数名/节点 id 的确定性顺序生成所有顶层 def。"""
        definitions = sorted(
            (
                node
                for node in self.program.nodes.values()
                if isinstance(node, FuncDefNode)
            ),
            key=lambda node: (node.name, node.node_id),
        )
        for node in definitions:
            params = ", ".join(self._var(param) for param in node.params)
            self.emit(f"def {self._func(node.name)}({params}):", node.node_id)
            self._indent_level += 1
            targets = [edge.target for edge in self._successors(node.node_id)]
            before = self._statement_count
            if len(targets) == 1:
                self._emit_from(targets[0], frozenset())
            if self._statement_count == before:
                self.emit("pass", node.node_id)
            self._indent_level -= 1

    def visit_FuncDefNode(self, node: FuncDefNode, stop: frozenset[str]) -> None:
        """func_def 不应进入主流程。"""
        raise CodegenError(f"func_def 节点“{node.node_id}”不应进入主流程")

    def visit_ReturnNode(self, node: ReturnNode, stop: frozenset[str]) -> None:
        """return 节点生成 return 或 return expr，并终止当前路径。"""
        if node.expr is None:
            self.emit("return", node.node_id)
        else:
            self.emit(f"return {self._expr(node.expr)}", node.node_id)

    def visit_CallFuncNode(self, node: CallFuncNode, stop: frozenset[str]) -> None:
        """call_func 节点生成函数调用，可选接收返回值。"""
        args = ", ".join(self._expr(arg) for arg in node.args)
        call = f"{self._func(node.func)}({args})"
        prefix = f"{self._var(node.var)} = " if node.var else ""
        self.emit(f"{prefix}{call}", node.node_id)
        self._follow(node.node_id, stop)

    def visit_ForRangeNode(self, node: ForRangeNode, stop: frozenset[str]) -> None:
        """for_range 节点生成 for ... in range(...)，随后生成 exit 分支。"""
        body_target = self._target(node.node_id, "body")
        exit_target = self._target(node.node_id, "exit")
        args = [self._expr(node.start), self._expr(node.end)]
        if node.step is not None:
            args.append(self._expr(node.step))
        self.emit(
            f"for {self._var(node.var)} in range({', '.join(args)}):",
            node.node_id,
        )
        self._indent_level += 1
        body_stop = stop | {node.node_id}
        if self._emit_from(body_target, body_stop) == 0:
            self.emit("pass", node.node_id)
        self._indent_level -= 1
        self._emit_from(exit_target, stop)

    def visit_BreakNode(self, node: BreakNode, stop: frozenset[str]) -> None:
        """break 节点终止当前循环体路径。"""
        self.emit("break", node.node_id)

    def visit_ContinueNode(self, node: ContinueNode, stop: frozenset[str]) -> None:
        """continue 节点终止当前迭代路径。"""
        self.emit("continue", node.node_id)

    def visit_ListCreateNode(self, node: ListCreateNode, stop: frozenset[str]) -> None:
        """list_create 节点生成列表字面量。"""
        items = ", ".join(self._expr(item) for item in node.items)
        self.emit(f"{self._var(node.var)} = [{items}]", node.node_id)
        self._follow(node.node_id, stop)

    def visit_ListSetNode(self, node: ListSetNode, stop: frozenset[str]) -> None:
        """list_set 节点生成按下标赋值。"""
        self.emit(
            f"{self._var(node.list_name)}[{self._expr(node.index)}] = "
            f"{self._expr(node.expr)}",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_ListLenNode(self, node: ListLenNode, stop: frozenset[str]) -> None:
        """list_len 节点生成 len(list)。"""
        self.emit(
            f"{self._var(node.var)} = len({self._var(node.list_name)})",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_ListPopNode(self, node: ListPopNode, stop: frozenset[str]) -> None:
        """list_pop 节点生成 pop() 或 pop(index)。"""
        call = (
            f"{self._var(node.list_name)}.pop({self._expr(node.index)})"
            if node.index is not None
            else f"{self._var(node.list_name)}.pop()"
        )
        prefix = f"{self._var(node.var)} = " if node.var else ""
        self.emit(f"{prefix}{call}", node.node_id)
        self._follow(node.node_id, stop)

    def visit_ListSortNode(self, node: ListSortNode, stop: frozenset[str]) -> None:
        """list_sort 节点生成 sort(reverse=...)。"""
        self.emit(
            f"{self._var(node.list_name)}.sort(reverse={node.reverse})",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_ListSliceNode(self, node: ListSliceNode, stop: frozenset[str]) -> None:
        """list_slice 节点生成切片赋值。"""
        start = self._expr(node.start) if node.start is not None else ""
        end = self._expr(node.end) if node.end is not None else ""
        self.emit(
            f"{self._var(node.var)} = {self._var(node.list_name)}[{start}:{end}]",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_DictCreateNode(self, node: DictCreateNode, stop: frozenset[str]) -> None:
        """dict_create 节点按数组顺序生成字典字面量。"""
        entries = ", ".join(
            f"{self._expr(key)}: {self._expr(value)}"
            for key, value in node.entries
        )
        self.emit(f"{self._var(node.var)} = {{{entries}}}", node.node_id)
        self._follow(node.node_id, stop)

    def visit_DictSetNode(self, node: DictSetNode, stop: frozenset[str]) -> None:
        """dict_set 节点生成按键赋值。"""
        self.emit(
            f"{self._var(node.dict_name)}[{self._expr(node.key)}] = "
            f"{self._expr(node.value)}",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_DictGetNode(self, node: DictGetNode, stop: frozenset[str]) -> None:
        """dict_get 节点生成 get() 或下标读取。"""
        if node.default is None:
            expression = (
                f"{self._var(node.dict_name)}[{self._expr(node.key)}]"
            )
        else:
            expression = (
                f"{self._var(node.dict_name)}.get("
                f"{self._expr(node.key)}, {self._expr(node.default)})"
            )
        self.emit(f"{self._var(node.var)} = {expression}", node.node_id)
        self._follow(node.node_id, stop)

    def visit_DictHasNode(self, node: DictHasNode, stop: frozenset[str]) -> None:
        """dict_has 节点生成 in 判断。"""
        self.emit(
            f"{self._var(node.var)} = {self._expr(node.key)} in "
            f"{self._var(node.dict_name)}",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_MathAdvancedNode(
        self, node: MathAdvancedNode, stop: frozenset[str]
    ) -> None:
        """math_advanced 节点生成确定性的数学表达式。"""
        operands = [self._expr(item) for item in node.operands]
        if node.op == "pow":
            expression = f"({operands[0]}) ** ({operands[1]})"
        elif node.op == "floordiv":
            expression = f"({operands[0]}) // ({operands[1]})"
        elif node.op == "mod":
            expression = f"({operands[0]}) % ({operands[1]})"
        elif node.op == "abs":
            expression = f"abs({operands[0]})"
        elif node.op in {"min", "max"}:
            expression = f"{node.op}({', '.join(operands)})"
        else:
            raise CodegenError(f"不支持的实验运算符“{node.op}”")
        self.emit(f"{self._var(node.var)} = {expression}", node.node_id)
        self._follow(node.node_id, stop)

    def visit_StringOpNode(self, node: StringOpNode, stop: frozenset[str]) -> None:
        """string_op 节点生成安全的字符串运算。"""
        left = self._expr(node.left)
        right = self._expr(node.right) if node.right is not None else None
        if node.op == "concat":
            expression = f"({left}) + ({right})"
        elif node.op in {"upper", "lower", "len"}:
            expression = f"{node.op}({left})"
        elif node.op == "slice":
            expression = f"({left})[0:({right})]"
        else:
            raise CodegenError(f"不支持的字符串运算符“{node.op}”")
        self.emit(f"{self._var(node.var)} = {expression}", node.node_id)
        self._follow(node.node_id, stop)

    def visit_TypeConvertNode(
        self, node: TypeConvertNode, stop: frozenset[str]
    ) -> None:
        """type_convert 节点生成 int/float/str/bool 转换。"""
        if node.target not in {"int", "float", "str", "bool"}:
            raise CodegenError(f"不支持的类型转换“{node.target}”")
        self.emit(
            f"{self._var(node.var)} = {node.target}({self._expr(node.expr)})",
            node.node_id,
        )
        self._follow(node.node_id, stop)

    def visit_AssertNode(self, node: AssertNode, stop: frozenset[str]) -> None:
        """assert_node 节点生成 assert 语句。"""
        condition = self._expr(node.cond)
        if node.message:
            self.emit(
                f"assert {condition}, {self._string(node.message)}",
                node.node_id,
            )
        else:
            self.emit(f"assert {condition}", node.node_id)
        self._follow(node.node_id, stop)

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
