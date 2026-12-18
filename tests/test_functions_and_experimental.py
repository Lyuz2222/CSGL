"""自定义函数与实验性节点的 codegen / L1 / 权限回归。"""

from __future__ import annotations

import io
import os
from contextlib import redirect_stdout
from unittest.mock import patch

from backend.ast_builder import build_ast
from backend.codegen import generate
from backend.error_mapper import run_generated
from backend.flow_validator import validate_flow


def _chain(nodes: list[dict]) -> dict:
    """把节点串成 start -> ... -> end。"""
    all_nodes = [{"id": "s", "type": "start"}, *nodes, {"id": "e", "type": "end"}]
    ids = [node["id"] for node in all_nodes]
    return {
        "version": "0.1",
        "nodes": all_nodes,
        "edges": [
            {"from": source, "to": target}
            for source, target in zip(ids, ids[1:])
        ],
    }


def _graph(nodes: list[dict], edges: list[dict]) -> dict:
    """用显式节点和边构造流程。"""
    return {"version": "0.1", "nodes": nodes, "edges": edges}


def _gen(flow: dict, mode: str = "experimental"):
    """在指定模式下校验并生成代码。"""
    with patch.dict(os.environ, {"CSGL_MODE": mode}):
        issues = validate_flow(flow)
        assert not issues, issues
        return generate(build_ast(flow))


def _assert_source_map(generated) -> None:
    """source_map 必须覆盖每一行生成代码。"""
    total = len(generated.code.splitlines())
    assert len(generated.source_map) == total
    assert sorted(generated.source_map) == list(range(1, total + 1))


SIMPLE_EXPERIMENTAL_CASES = [
    (
        "list_create",
        {"id": "n1", "type": "list_create", "var": "items", "items": ["1", "2"]},
        "items = [1, 2]",
    ),
    (
        "list_set",
        {"id": "n1", "type": "list_set", "list_name": "items", "index": "0", "expr": "9"},
        "items[0] = 9",
    ),
    (
        "list_len",
        {"id": "n1", "type": "list_len", "var": "count", "list_name": "items"},
        "count = len(items)",
    ),
    (
        "list_pop",
        {"id": "n1", "type": "list_pop", "var": "last", "list_name": "items", "index": "0"},
        "last = items.pop(0)",
    ),
    (
        "list_sort",
        {"id": "n1", "type": "list_sort", "list_name": "items", "reverse": True},
        "items.sort(reverse=True)",
    ),
    (
        "list_slice",
        {"id": "n1", "type": "list_slice", "var": "part", "list_name": "items", "start": "1", "end": "3"},
        "part = items[1:3]",
    ),
    (
        "dict_create",
        {
            "id": "n1",
            "type": "dict_create",
            "var": "scores",
            "entries": [
                {"key_expr": '"math"', "value_expr": "90"},
                {"key_expr": '"english"', "value_expr": "85"},
            ],
        },
        'scores = {"math": 90, "english": 85}',
    ),
    (
        "dict_set",
        {"id": "n1", "type": "dict_set", "dict_name": "scores", "key_expr": '"art"', "value_expr": "80"},
        'scores["art"] = 80',
    ),
    (
        "dict_get",
        {"id": "n1", "type": "dict_get", "var": "score", "dict_name": "scores", "key_expr": '"math"', "default": "0"},
        'score = scores.get("math", 0)',
    ),
    (
        "dict_has",
        {"id": "n1", "type": "dict_has", "var": "has_math", "dict_name": "scores", "key_expr": '"math"'},
        'has_math = "math" in scores',
    ),
    (
        "math_advanced",
        {"id": "n1", "type": "math_advanced", "var": "value", "op": "pow", "operands": ["2", "3"]},
        "value = (2) ** (3)",
    ),
    (
        "string_op",
        {"id": "n1", "type": "string_op", "var": "text", "op": "upper", "left": '"hello"'},
        'text = upper("hello")',
    ),
    (
        "type_convert",
        {"id": "n1", "type": "type_convert", "var": "number", "target": "int", "expr": '"42"'},
        'number = int("42")',
    ),
    (
        "assert_node",
        {"id": "n1", "type": "assert_node", "cond": "1 < 2", "message": "必须成立"},
        'assert 1 < 2, "必须成立"',
    ),
]


def test_simple_experimental_nodes() -> None:
    """每个简单实验节点至少生成一条预期代码。"""
    for name, node, expected in SIMPLE_EXPERIMENTAL_CASES:
        generated = _gen(_chain([node]))
        assert expected in generated.code, (name, generated.code)
        _assert_source_map(generated)


def test_for_range_codegen() -> None:
    """for_range 生成 for/range 并保留 exit 分支。"""
    flow = _graph(
        [
            {"id": "s", "type": "start"},
            {"id": "f", "type": "for_range", "var": "i", "start": "0", "end": "5", "step": "2"},
            {"id": "a", "type": "assign", "var": "x", "expr": "i"},
            {"id": "e", "type": "end"},
        ],
        [
            {"from": "s", "to": "f"},
            {"from": "f", "to": "a", "label": "body"},
            {"from": "a", "to": "f"},
            {"from": "f", "to": "e", "label": "exit"},
        ],
    )
    generated = _gen(flow)
    assert "for i in range(0, 5, 2):" in generated.code
    _assert_source_map(generated)


def _loop_with(terminator: str) -> dict:
    """构造包含 break/continue 的合法循环。"""
    return _graph(
        [
            {"id": "s", "type": "start"},
            {"id": "l", "type": "loop", "cond": "True"},
            {"id": "a", "type": "assign", "var": "x", "expr": "1"},
            {"id": "b", "type": "if", "cond": "x > 0"},
            {"id": "t", "type": terminator},
            {"id": "e", "type": "end"},
        ],
        [
            {"from": "s", "to": "l"},
            {"from": "l", "to": "a", "label": "body"},
            {"from": "a", "to": "b"},
            {"from": "b", "to": "t", "label": "true"},
            {"from": "b", "to": "l", "label": "false"},
            {"from": "l", "to": "e", "label": "exit"},
        ],
    )


def test_break_and_continue_codegen() -> None:
    """break/continue 只能位于循环体内并生成对应语句。"""
    for terminator, expected in [("break_node", "break"), ("continue_node", "continue")]:
        generated = _gen(_loop_with(terminator))
        assert expected in generated.code
        _assert_source_map(generated)


def _function_flow() -> dict:
    """定义 add(a, b) 并在主流程调用的完整流程。"""
    return _graph(
        [
            {"id": "s", "type": "start"},
            {"id": "c", "type": "call_func", "func": "add", "args": ["1", "2"], "var": "r"},
            {"id": "p", "type": "print", "expr": "r"},
            {"id": "e", "type": "end"},
            {"id": "fd", "type": "func_def", "name": "add", "params": ["a", "b"]},
            {"id": "body", "type": "assign", "var": "total", "expr": "a + b"},
            {"id": "ret", "type": "return", "expr": "total"},
        ],
        [
            {"from": "s", "to": "c"},
            {"from": "c", "to": "p"},
            {"from": "p", "to": "e"},
            {"from": "fd", "to": "body"},
            {"from": "body", "to": "ret"},
        ],
    )


def test_function_definition_and_call() -> None:
    """函数定义先于主流程生成，并支持返回值。"""
    generated = _gen(_function_flow(), mode="standard")
    assert "def add(a, b):" in generated.code
    assert "r = add(1, 2)" in generated.code
    assert generated.code.index("def add") < generated.code.index("r = add")
    _assert_source_map(generated)


def test_recursive_function_runs() -> None:
    """递归函数可执行并返回正确结果。"""
    flow = _graph(
        [
            {"id": "s", "type": "start"},
            {"id": "c", "type": "call_func", "func": "fact", "args": ["5"], "var": "answer"},
            {"id": "p", "type": "print", "expr": "answer"},
            {"id": "e", "type": "end"},
            {"id": "fd", "type": "func_def", "name": "fact", "params": ["n"]},
            {"id": "cond", "type": "if", "cond": "n <= 1"},
            {"id": "one", "type": "return", "expr": "1"},
            {"id": "rec", "type": "return", "expr": "fact(n - 1) * n"},
        ],
        [
            {"from": "s", "to": "c"},
            {"from": "c", "to": "p"},
            {"from": "p", "to": "e"},
            {"from": "fd", "to": "cond"},
            {"from": "cond", "to": "one", "label": "true"},
            {"from": "cond", "to": "rec", "label": "false"},
        ],
    )
    generated = _gen(flow)
    buffer = io.StringIO()
    with redirect_stdout(buffer):
        run_generated(generated)
    assert buffer.getvalue().strip() == "120"


def test_function_l1_errors() -> None:
    """重复函数名、非法标识符、未定义调用、参数数量都有 L1 错误。"""
    duplicate = _graph(
        [
            {"id": "s", "type": "start"},
            {"id": "e", "type": "end"},
            {"id": "f1", "type": "func_def", "name": "f", "params": []},
            {"id": "r1", "type": "return"},
            {"id": "f2", "type": "func_def", "name": "f", "params": []},
            {"id": "r2", "type": "return"},
        ],
        [
            {"from": "s", "to": "e"},
            {"from": "f1", "to": "r1"},
            {"from": "f2", "to": "r2"},
        ],
    )
    with patch.dict(os.environ, {"CSGL_MODE": "standard"}):
        assert any(
            issue.code == "DUPLICATE_FUNCTION" for issue in validate_flow(duplicate)
        )

    undefined = _chain(
        [{"id": "n1", "type": "call_func", "func": "missing", "args": []}]
    )
    with patch.dict(os.environ, {"CSGL_MODE": "standard"}):
        assert any(
            issue.code == "UNDEFINED_FUNCTION" for issue in validate_flow(undefined)
        )

    return_outside = _graph(
        [
            {"id": "s", "type": "start"},
            {"id": "r", "type": "return", "expr": "1"},
        ],
        [{"from": "s", "to": "r"}],
    )
    with patch.dict(os.environ, {"CSGL_MODE": "standard"}):
        assert any(
            issue.code == "RETURN_OUTSIDE_FUNCTION"
            for issue in validate_flow(return_outside)
        )

    mismatch = _graph(
        [
            {"id": "s", "type": "start"},
            {"id": "c", "type": "call_func", "func": "add", "args": ["1"]},
            {"id": "e", "type": "end"},
            {"id": "fd", "type": "func_def", "name": "add", "params": ["a", "b"]},
            {"id": "r", "type": "return", "expr": "a + b"},
        ],
        [
            {"from": "s", "to": "c"},
            {"from": "c", "to": "e"},
            {"from": "fd", "to": "r"},
        ],
    )
    with patch.dict(os.environ, {"CSGL_MODE": "standard"}):
        assert any(
            issue.code == "ARGUMENT_COUNT_MISMATCH"
            for issue in validate_flow(mismatch)
        )


def test_version_permissions() -> None:
    """standard 允许函数禁止实验节点；edu 两者都禁止。"""
    function_flow = _function_flow()
    experimental_flow = _chain(
        [{"id": "n1", "type": "list_create", "var": "items", "items": []}]
    )

    with patch.dict(os.environ, {"CSGL_MODE": "standard"}):
        assert not validate_flow(function_flow)
        issues = validate_flow(experimental_flow)
        assert any(
            issue.code == "MODE_UNSUPPORTED_EXPERIMENTAL"
            and "标准版" in issue.message
            for issue in issues
        )

    with patch.dict(os.environ, {"CSGL_MODE": "edu"}):
        function_issues = validate_flow(function_flow)
        assert any(
            issue.code == "MODE_UNSUPPORTED_FUNCTION"
            and "教育版" in issue.message
            for issue in function_issues
        )
        experimental_issues = validate_flow(experimental_flow)
        assert any(
            issue.code == "MODE_UNSUPPORTED_EXPERIMENTAL"
            and "教育版" in issue.message
            for issue in experimental_issues
        )


def test_deterministic_codegen() -> None:
    """同一输入两次生成逐字节相等。"""
    first = _gen(_function_flow())
    second = _gen(_function_flow())
    assert first.code == second.code
    assert first.source_map == second.source_map


def main() -> int:
    """运行全部函数/实验节点回归。"""
    tests = [
        test_simple_experimental_nodes,
        test_for_range_codegen,
        test_break_and_continue_codegen,
        test_function_definition_and_call,
        test_recursive_function_runs,
        test_function_l1_errors,
        test_version_permissions,
        test_deterministic_codegen,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
