"""第 3 周验收用例：确定性、source_map 完整性、calc 执行、零除异常。"""

from __future__ import annotations

import io
from contextlib import redirect_stdout
from pathlib import Path

from backend.ast_builder import build_ast
from backend.codegen import generate
from backend.executor import execute
from backend.flow_loader import load_flow

_ROOT = Path(__file__).resolve().parent.parent


def test_deterministic_codegen() -> None:
    """同一 AST 两次 codegen 必须逐字节相等。"""
    program = build_ast(load_flow(_ROOT / "examples" / "calc.snack"))
    first = generate(program)
    second = generate(program)
    assert first.code == second.code
    assert first.source_map == second.source_map


def test_source_map_covers_every_line() -> None:
    """source_map 条目数必须等于生成代码总行数。"""
    program = build_ast(load_flow(_ROOT / "examples" / "calc.snack"))
    generated = generate(program)
    total_lines = len(generated.code.splitlines())
    assert len(generated.source_map) == total_lines
    assert sorted(generated.source_map) == list(range(1, total_lines + 1))
    assert set(generated.source_map.values()) <= set(program.nodes)


def test_calc_runs() -> None:
    """calc.snack 应打印分支结果并循环输出 1 到 3。"""
    program = build_ast(load_flow(_ROOT / "examples" / "calc.snack"))
    generated = generate(program)
    buffer = io.StringIO()
    with redirect_stdout(buffer):
        execute(generated.code, generated.source_map)
    assert buffer.getvalue().splitlines() == ["x 大于 3", "1", "2", "3"]


def test_zero_division_propagates() -> None:
    """a / 0 目前应直接抛出 ZeroDivisionError，供第 4 周映射。"""
    flow = {
        "version": "0.1",
        "nodes": [
            {"id": "s", "type": "start"},
            {"id": "a", "type": "assign", "var": "a", "expr": "10 / 0"},
            {"id": "e", "type": "end"},
        ],
        "edges": [{"from": "s", "to": "a"}, {"from": "a", "to": "e"}],
    }
    generated = generate(build_ast(flow))
    try:
        execute(generated.code, generated.source_map)
    except ZeroDivisionError:
        return
    raise AssertionError("预期 ZeroDivisionError 未被抛出")


def test_sandbox_blocks_non_whitelisted_builtins() -> None:
    """白名单之外的内建函数（如 open）在沙箱中不可用。"""
    try:
        execute("open('x')", {1: "s"})
    except NameError:
        return
    raise AssertionError("预期 open 被沙箱拦截")


def main() -> int:
    """依次运行全部用例。"""
    tests = [
        test_deterministic_codegen,
        test_source_map_covers_every_line,
        test_calc_runs,
        test_zero_division_propagates,
        test_sandbox_blocks_non_whitelisted_builtins,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
