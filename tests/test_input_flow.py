"""输入节点：need_input 协议与多次输入回归。"""

from __future__ import annotations

import os
from unittest.mock import patch

from backend.main import _run_snack


def _flow(nodes: list[dict]) -> dict:
    """把节点串成 start -> ... -> end 的简单流程。"""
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


def _input_flow() -> dict:
    """一个 input -> print 的流程。"""
    return _flow(
        [
            {"id": "n1", "type": "input", "var": "name", "prompt": "请输入姓名"},
            {"id": "n2", "type": "print", "expr": "name"},
        ]
    )


def test_missing_input_returns_need_input() -> None:
    """没有 input_values 时返回结构化 need_input。"""
    result = _run_snack(_input_flow())
    assert result["success"] is False
    assert result["need_input"] is True
    assert result["prompt"] == "请输入姓名"
    assert result["node_id"] == "n1"
    assert result["input_count"] == 0


def test_input_value_executes() -> None:
    """提供输入后正常执行。"""
    flow = _input_flow()
    flow["input_values"] = ["Ada"]
    result = _run_snack(flow)
    assert result["success"] is True
    assert result["output"].strip() == "Ada"


def test_multiple_inputs_in_order() -> None:
    """多个输入节点按执行顺序依次询问。"""
    flow = _flow(
        [
            {"id": "n1", "type": "input", "var": "name", "prompt": "姓名"},
            {"id": "n2", "type": "input", "var": "age", "prompt": "年龄"},
            {"id": "n3", "type": "print", "expr": "name"},
            {"id": "n4", "type": "print", "expr": "age"},
        ]
    )

    first = _run_snack({**flow, "input_values": ["Ada"]})
    assert first["need_input"] is True
    assert first["prompt"] == "年龄"
    assert first["node_id"] == "n2"
    assert first["input_count"] == 1

    second = _run_snack({**flow, "input_values": ["Ada", "18"]})
    assert second["success"] is True
    assert second["output"].splitlines() == ["Ada", "18"]


def test_partial_output_preserved() -> None:
    """遇到输入前的输出会随 need_input 一并返回。"""
    flow = _flow(
        [
            {"id": "n1", "type": "print", "expr": '"before"'},
            {"id": "n2", "type": "input", "var": "value", "prompt": "值"},
            {"id": "n3", "type": "print", "expr": "value"},
        ]
    )
    result = _run_snack(flow)
    assert result["need_input"] is True
    assert result["output"].strip() == "before"


def test_invalid_input_values_rejected() -> None:
    """input_values 必须是字符串数组。"""
    flow = _input_flow()
    flow["input_values"] = [1, 2]
    result = _run_snack(flow)
    assert result["success"] is False
    assert "input_values" in result["error"]


def test_edu_mode_keeps_input_working() -> None:
    """教育版仍允许受控 input，同时保持沙盒。"""
    flow = _input_flow()
    flow["input_values"] = ["课堂"]
    with patch.dict(os.environ, {"CSGL_MODE": "edu"}):
        result = _run_snack(flow)
    assert result["success"] is True
    assert result["output"].strip() == "课堂"


def main() -> int:
    """运行输入节点全部回归用例。"""
    tests = [
        test_missing_input_returns_need_input,
        test_input_value_executes,
        test_multiple_inputs_in_order,
        test_partial_output_preserved,
        test_invalid_input_values_rejected,
        test_edu_mode_keeps_input_working,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
