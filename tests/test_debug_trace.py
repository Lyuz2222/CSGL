"""调试执行轨迹：线性、分支、循环、输入、错误、步数上限与模式约束。"""

from __future__ import annotations

import os
from unittest.mock import patch

from backend import config
from backend.main import _run_snack


def _flow(nodes: list[dict], edges: list[dict]) -> dict:
    """构造完整流程。"""
    return {"version": "0.1", "nodes": nodes, "edges": edges}


def _linear() -> dict:
    """start -> assign -> print -> end。"""
    return _flow(
        [
            {"id": "s", "type": "start"},
            {"id": "n1", "type": "assign", "var": "score", "expr": "85"},
            {"id": "n2", "type": "print", "expr": "score"},
            {"id": "e", "type": "end"},
        ],
        [
            {"from": "s", "to": "n1"},
            {"from": "n1", "to": "n2"},
            {"from": "n2", "to": "e"},
        ],
    )


def _loop() -> dict:
    """带循环的流程，用于重复轨迹与步数上限。"""
    return _flow(
        [
            {"id": "s", "type": "start"},
            {"id": "n0", "type": "assign", "var": "i", "expr": "0"},
            {"id": "l", "type": "loop", "cond": "i < 2"},
            {"id": "n1", "type": "assign", "var": "i", "expr": "i + 1"},
            {"id": "e", "type": "end"},
        ],
        [
            {"from": "s", "to": "n0"},
            {"from": "n0", "to": "l"},
            {"from": "l", "to": "n1", "label": "body"},
            {"from": "n1", "to": "l"},
            {"from": "l", "to": "e", "label": "exit"},
        ],
    )


def test_linear_trace() -> None:
    """线性流程按节点顺序记录，并带变量快照。"""
    result = _run_snack({**_linear(), "debug": True})
    assert result["success"] is True
    trace = result["trace"]
    assert [step["node_id"] for step in trace] == ["n1", "n2"]
    assert trace[0]["seq"] == 1 and trace[1]["seq"] == 2
    assert trace[1]["vars"]["score"] == 85
    assert list(trace[1]["vars"]) == sorted(trace[1]["vars"])


def test_if_trace() -> None:
    """if 分支只记录实际执行路径。"""
    flow = _flow(
        [
            {"id": "s", "type": "start"},
            {"id": "a", "type": "assign", "var": "x", "expr": "1"},
            {"id": "i", "type": "if", "cond": "x > 0"},
            {"id": "t", "type": "print", "expr": '"yes"'},
            {"id": "f", "type": "print", "expr": '"no"'},
            {"id": "e", "type": "end"},
        ],
        [
            {"from": "s", "to": "a"},
            {"from": "a", "to": "i"},
            {"from": "i", "to": "t", "label": "true"},
            {"from": "i", "to": "f", "label": "false"},
            {"from": "t", "to": "e"},
            {"from": "f", "to": "e"},
        ],
    )
    result = _run_snack({**flow, "debug": True})
    ids = [step["node_id"] for step in result["trace"]]
    assert "t" in ids and "f" not in ids


def test_loop_trace_repeats() -> None:
    """循环体会在轨迹中重复出现。"""
    result = _run_snack({**_loop(), "debug": True})
    ids = [step["node_id"] for step in result["trace"]]
    assert ids.count("n1") == 2
    assert ids.index("l") < ids.index("n1")


def test_input_trace() -> None:
    """输入节点先返回 need_input，补充输入后可继续。"""
    flow = _flow(
        [
            {"id": "s", "type": "start"},
            {"id": "i", "type": "input", "var": "name", "prompt": "姓名"},
            {"id": "p", "type": "print", "expr": "name"},
            {"id": "e", "type": "end"},
        ],
        [
            {"from": "s", "to": "i"},
            {"from": "i", "to": "p"},
            {"from": "p", "to": "e"},
        ],
    )
    first = _run_snack({**flow, "debug": True})
    assert first["need_input"] is True
    assert first["prompt"] == "姓名"

    second = _run_snack({**flow, "debug": True, "input_values": ["Ada"]})
    assert second["success"] is True
    assert [step["node_id"] for step in second["trace"]] == ["i", "p"]


def test_runtime_error_keeps_trace() -> None:
    """运行时错误保留出错前轨迹并映射到节点。"""
    flow = _flow(
        [
            {"id": "s", "type": "start"},
            {"id": "a", "type": "assign", "var": "x", "expr": "1 / 0"},
            {"id": "e", "type": "end"},
        ],
        [{"from": "s", "to": "a"}, {"from": "a", "to": "e"}],
    )
    result = _run_snack({**flow, "debug": True})
    assert result["success"] is False
    assert result["node_id"] == "a"
    assert result["trace"][0]["node_id"] == "a"


def test_max_steps_warning() -> None:
    """超过最大步数后停止记录并返回 warning。"""
    with patch.object(config, "DEBUG_MAX_STEPS", {"standard": 3}):
        result = _run_snack({**_loop(), "debug": True})
    assert len(result["trace"]) <= 3
    assert "已停止记录" in result["trace_warning"]


def test_normal_run_has_no_trace() -> None:
    """普通运行不返回 trace 字段。"""
    result = _run_snack(_linear())
    assert result["success"] is True
    assert "trace" not in result


def test_trace_is_deterministic() -> None:
    """同一输入两次 trace 完全一致。"""
    first = _run_snack({**_loop(), "debug": True})["trace"]
    second = _run_snack({**_loop(), "debug": True})["trace"]
    assert first == second


def test_edu_timeout_still_applies() -> None:
    """教育版调试仍受超时限制。"""
    flow = _flow(
        [
            {"id": "s", "type": "start"},
            {"id": "l", "type": "loop", "cond": "True"},
            {"id": "a", "type": "assign", "var": "x", "expr": "1"},
            {"id": "e", "type": "end"},
        ],
        [
            {"from": "s", "to": "l"},
            {"from": "l", "to": "a", "label": "body"},
            {"from": "a", "to": "l"},
            {"from": "l", "to": "e", "label": "exit"},
        ],
    )
    with (
        patch.dict(os.environ, {"CSGL_MODE": "edu"}),
        patch.object(config, "EDU_TIMEOUT_SECONDS", 0.05),
    ):
        result = _run_snack({**flow, "debug": True})
    assert result["success"] is False
    assert "超时" in result["error"]


def main() -> int:
    """运行调试轨迹回归。"""
    tests = [
        test_linear_trace,
        test_if_trace,
        test_loop_trace_repeats,
        test_input_trace,
        test_runtime_error_keeps_trace,
        test_max_steps_warning,
        test_normal_run_has_no_trace,
        test_trace_is_deterministic,
        test_edu_timeout_still_applies,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
