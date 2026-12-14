"""A1-A6 验收标准回归测试。"""

from __future__ import annotations

import io
import json
import tempfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from typing import Any

from backend.ast_builder import build_ast
from backend.codegen import generate
from backend.error_mapper import CSGLRuntimeError, run_generated
from backend.expr_parser import ExpressionSyntaxError, parse_expression
from backend.flow_loader import load_flow
from backend.flow_validator import validate_flow
from backend.main import main as cli_main

_ROOT = Path(__file__).resolve().parent.parent
_EXAMPLES = _ROOT / "examples"


def _flow(nodes: list[dict[str, Any]], edges: list[dict[str, Any]]) -> dict[str, Any]:
    """构造最小流程字典。"""
    return {"version": "0.1", "nodes": nodes, "edges": edges}


def _run_cli(arguments: list[str]) -> tuple[int, str, str]:
    """运行 CLI 并捕获 (退出码, stdout, stderr)。"""
    stdout, stderr = io.StringIO(), io.StringIO()
    with redirect_stdout(stdout), redirect_stderr(stderr):
        code = cli_main(arguments)
    return code, stdout.getvalue(), stderr.getvalue()


def _runtime_issue(flow: dict[str, Any]):
    """生成并执行流程，返回映射后的 L3 issue。"""
    generated = generate(build_ast(flow))
    try:
        run_generated(generated)
    except CSGLRuntimeError as exc:
        return exc.issue
    raise AssertionError("预期抛出 CSGLRuntimeError")


def test_a1_deterministic_codegen() -> None:
    """A1：同一 .snack 两次 codegen 输出逐字节相等。"""
    program = build_ast(load_flow(_EXAMPLES / "calc.snack"))
    assert generate(program).code == generate(program).code


def test_a2_ten_invalid_flows() -> None:
    """A2：10 个非法流程全部被 L1 拦截且带正确 node_id。"""
    cases: list[tuple[dict[str, Any], str, set[str]]] = [
        (
            _flow(
                [
                    {"id": "p", "type": "print", "expr": "1"},
                    {"id": "e", "type": "end"},
                ],
                [{"from": "p", "to": "e"}],
            ),
            "NO_START",
            {""},
        ),
        (
            _flow(
                [
                    {"id": "s1", "type": "start"},
                    {"id": "s2", "type": "start"},
                    {"id": "e", "type": "end"},
                ],
                [{"from": "s1", "to": "e"}, {"from": "s2", "to": "e"}],
            ),
            "MULTIPLE_START",
            {"s1", "s2"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "p", "type": "print", "expr": "1"},
                ],
                [{"from": "s", "to": "p"}],
            ),
            "DEAD_END",
            {"p"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "i", "type": "if", "cond": "x"},
                    {"id": "e", "type": "end"},
                ],
                [
                    {"from": "s", "to": "i"},
                    {"from": "i", "to": "e", "label": "false"},
                ],
            ),
            "IF_MISSING_BRANCH",
            {"i"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "i", "type": "if", "cond": "x"},
                    {"id": "e", "type": "end"},
                ],
                [
                    {"from": "s", "to": "i"},
                    {"from": "i", "to": "e", "label": "true"},
                ],
            ),
            "IF_MISSING_BRANCH",
            {"i"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "l", "type": "loop", "cond": "x"},
                    {"id": "e", "type": "end"},
                ],
                [
                    {"from": "s", "to": "l"},
                    {"from": "l", "to": "e", "label": "exit"},
                ],
            ),
            "LOOP_MISSING_BRANCH",
            {"l"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "l", "type": "loop", "cond": "x"},
                    {"id": "p", "type": "print", "expr": "1"},
                ],
                [
                    {"from": "s", "to": "l"},
                    {"from": "l", "to": "p", "label": "body"},
                    {"from": "p", "to": "l"},
                ],
            ),
            "LOOP_MISSING_BRANCH",
            {"l"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "l", "type": "loop", "cond": "x"},
                    {"id": "p", "type": "print", "expr": "1"},
                    {"id": "e", "type": "end"},
                ],
                [
                    {"from": "s", "to": "l"},
                    {"from": "l", "to": "p", "label": "body"},
                    {"from": "l", "to": "e", "label": "exit"},
                    {"from": "p", "to": "e"},
                ],
            ),
            "LOOP_MISSING_BACK_EDGE",
            {"l"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "e", "type": "end"},
                    {"id": "p", "type": "print", "expr": "1"},
                ],
                [{"from": "s", "to": "e"}, {"from": "e", "to": "p"}],
            ),
            "EDGE_FROM_END",
            {"e"},
        ),
        (
            _flow(
                [
                    {"id": "s", "type": "start"},
                    {"id": "e", "type": "end"},
                    {"id": "p", "type": "print", "expr": "1"},
                ],
                [{"from": "s", "to": "e"}],
            ),
            "UNREACHABLE_NODE",
            {"p"},
        ),
    ]

    for index, (flow, code, node_ids) in enumerate(cases, start=1):
        issues = validate_flow(flow)
        matched = [
            issue
            for issue in issues
            if issue.code == code and issue.node_id in node_ids
        ]
        assert matched, f"第 {index} 个非法流程未被 {code} 拦截：{issues}"


def test_a3_expression_errors() -> None:
    """A3：3 类表达式错误均返回 node_id + 列号，不暴露 Lark 异常。"""
    cases = [
        ("(1 + 2", 7),
        ("1 @ 2", 3),
        ("1 +", 4),
    ]
    for source, column in cases:
        try:
            parse_expression(source, "n")
        except ExpressionSyntaxError as exc:
            issue = exc.issue
            assert issue.node_id == "n"
            assert issue.column == column
            assert "语法错误" in issue.message
        else:
            raise AssertionError(f"表达式 {source!r} 预期解析失败")


def test_a4_runtime_errors() -> None:
    """A4：3 类运行时错误全部映射到节点，不暴露 Python traceback。"""
    cases = [
        ({"id": "n_print", "type": "print", "expr": "b"}, "变量未定义"),
        (
            {"id": "n_assign", "type": "assign", "var": "a", "expr": "10 / 0"},
            "除零错误",
        ),
        (
            {
                "id": "n_assign",
                "type": "assign",
                "var": "a",
                "expr": '"abc" - 1',
            },
            "类型不匹配",
        ),
    ]
    for node, reason in cases:
        flow = _flow(
            [
                {"id": "s", "type": "start"},
                node,
                {"id": "e", "type": "end"},
            ],
            [
                {"from": "s", "to": node["id"]},
                {"from": node["id"], "to": "e"},
            ],
        )
        issue = _runtime_issue(flow)
        assert issue.node_id == node["id"]
        assert issue.line == 1
        assert reason in issue.message
        assert "Traceback" not in issue.message


def test_a5_check_cli() -> None:
    """A5：check 对合法流程返回 0，对非法流程返回非 0 并打印 L1 错误。"""
    code, stdout, _stderr = _run_cli(["check", str(_EXAMPLES / "calc.snack")])
    assert code == 0
    assert stdout.strip() == "OK"

    invalid = _flow(
        [
            {"id": "p", "type": "print", "expr": "1"},
            {"id": "e", "type": "end"},
        ],
        [{"from": "p", "to": "e"}],
    )
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "invalid.snack"
        path.write_text(json.dumps(invalid), encoding="utf-8")
        code, _stdout, stderr = _run_cli(["check", str(path)])
    assert code != 0
    assert "[NO_START]" in stderr


def test_a6_examples_run() -> None:
    """A6：至少 3 个 .snack 示例均可通过 CLI 成功执行。"""
    expected = {
        "hello.snack": ["你好，CSGL！"],
        "calc.snack": ["x 大于 3", "1", "2", "3"],
        "loop.snack": ["3", "2", "1"],
        "grade.snack": ["及格"],
    }
    for name, lines in expected.items():
        code, stdout, stderr = _run_cli([str(_EXAMPLES / name)])
        assert code == 0, f"{name} 执行失败：{stderr}"
        assert stdout.splitlines() == lines


def main() -> int:
    """依次运行全部验收用例。"""
    tests = [
        test_a1_deterministic_codegen,
        test_a2_ten_invalid_flows,
        test_a3_expression_errors,
        test_a4_runtime_errors,
        test_a5_check_cli,
        test_a6_examples_run,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个验收用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
