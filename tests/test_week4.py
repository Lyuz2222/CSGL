"""第 4 周验收用例：L2/L3 中文报错与 loop 体逃逸校验。"""

from __future__ import annotations

import io
import json
import tempfile
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from typing import Any

from backend.flow_loader import load_flow
from backend.flow_validator import validate_flow
from backend.main import main as cli_main

_ROOT = Path(__file__).resolve().parent.parent


def _single_node_flow(node: dict[str, Any]) -> dict[str, Any]:
    """构造 start -> node -> end 的最小流程。"""
    return {
        "version": "0.1",
        "nodes": [
            {"id": "n_start", "type": "start"},
            node,
            {"id": "n_end", "type": "end"},
        ],
        "edges": [
            {"from": "n_start", "to": node["id"]},
            {"from": node["id"], "to": "n_end"},
        ],
    }


def _run_flow(flow: dict[str, Any]) -> tuple[int, str]:
    """把流程写入临时文件并用 main 运行，返回 (退出码, stderr)。"""
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "case.snack"
        path.write_text(json.dumps(flow, ensure_ascii=False), encoding="utf-8")
        stderr = io.StringIO()
        with redirect_stdout(io.StringIO()), redirect_stderr(stderr):
            code = cli_main([str(path)])
    return code, stderr.getvalue()


def test_missing_right_paren_reports_l2() -> None:
    """缺少右括号应输出节点级 L2 中文错误。"""
    flow = _single_node_flow(
        {"id": "n_assign", "type": "assign", "var": "a", "expr": "(1 + 2"}
    )
    code, stderr = _run_flow(flow)
    assert code == 1
    assert stderr.startswith("节点 n_assign：表达式中第 1 行第 7 列语法错误：")
    assert "Traceback" not in stderr
    assert "lark" not in stderr.lower()


def test_name_error_reports_l3() -> None:
    """未定义变量应映射到 print 节点。"""
    flow = _single_node_flow({"id": "n_print", "type": "print", "expr": "b"})
    code, stderr = _run_flow(flow)
    assert code == 1
    assert stderr.strip() == "节点 n_print（生成第 1 行）出错：变量未定义：b"
    assert "Traceback" not in stderr


def test_zero_division_reports_l3() -> None:
    """除零应映射到 assign 节点。"""
    flow = _single_node_flow(
        {"id": "n_assign", "type": "assign", "var": "a", "expr": "10 / 0"}
    )
    code, stderr = _run_flow(flow)
    assert code == 1
    assert stderr.strip() == "节点 n_assign（生成第 1 行）出错：除零错误（除数不能为 0）"
    assert "Traceback" not in stderr


def test_type_error_reports_l3() -> None:
    """字符串减数字应映射为类型不匹配。"""
    flow = _single_node_flow(
        {"id": "n_assign", "type": "assign", "var": "a", "expr": '"abc" - 1'}
    )
    code, stderr = _run_flow(flow)
    assert code == 1
    assert stderr.strip() == (
        "节点 n_assign（生成第 1 行）出错：类型不匹配：str 与 int 不支持 - 运算"
    )
    assert "Traceback" not in stderr


def test_loop_body_cannot_escape() -> None:
    """循环体内部不允许绕过 exit 直接连到外部节点。"""
    flow = {
        "version": "0.1",
        "nodes": [
            {"id": "s", "type": "start"},
            {"id": "l", "type": "loop", "cond": "n > 0"},
            {"id": "p", "type": "print", "expr": "n"},
            {"id": "e", "type": "end"},
        ],
        "edges": [
            {"from": "s", "to": "l"},
            {"from": "l", "to": "p", "label": "body"},
            {"from": "l", "to": "e", "label": "exit"},
            {"from": "p", "to": "l"},
            {"from": "p", "to": "e"},
        ],
    }
    issues = validate_flow(flow)
    escapes = [issue for issue in issues if issue.code == "LOOP_BODY_ESCAPE"]
    assert len(escapes) == 1
    assert escapes[0].node_id == "p"
    assert "exit" in escapes[0].message


def test_valid_loop_has_no_escape_issue() -> None:
    """合法的 loop 流程不应触发 LOOP_BODY_ESCAPE。"""
    issues = validate_flow(load_flow(_ROOT / "examples" / "loop.snack"))
    assert [issue for issue in issues if issue.code == "LOOP_BODY_ESCAPE"] == []


def main() -> int:
    """依次运行全部用例。"""
    tests = [
        test_missing_right_paren_reports_l2,
        test_name_error_reports_l3,
        test_zero_division_reports_l3,
        test_type_error_reports_l3,
        test_loop_body_cannot_escape,
        test_valid_loop_has_no_escape_issue,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
