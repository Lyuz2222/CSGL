"""发行版模式：配置、沙盒、超时与节点拦截。"""

from __future__ import annotations

import os
from unittest.mock import patch

from backend import config
from backend.executor import build_globals, execute
from backend.flow_validator import validate_flow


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


def test_mode_fallback() -> None:
    """非法或缺失的 CSGL_MODE 回退 standard。"""
    with patch.dict(os.environ, {"CSGL_MODE": "weird"}):
        assert config.current_mode() == "standard"
    with patch.dict(os.environ, {}, clear=True):
        assert config.current_mode() == "standard"


def test_edu_blocks_advanced_nodes() -> None:
    """教育版拦截 call 等高级节点并返回 L1 错误。"""
    flow = _flow([{"id": "n1", "type": "call", "func": "print", "args": []}])
    with patch.dict(os.environ, {"CSGL_MODE": "edu"}):
        issues = validate_flow(flow)
    assert any(
        issue.code == "MODE_UNSUPPORTED_NODE" and "教育版" in issue.message
        for issue in issues
    )


def test_standard_allows_call_node() -> None:
    """标准版不拦截 call 节点。"""
    flow = _flow([{"id": "n1", "type": "call", "func": "print", "args": []}])
    with patch.dict(os.environ, {"CSGL_MODE": "standard"}):
        assert validate_flow(flow) == []


def test_edu_sandbox_and_timeout() -> None:
    """教育版不暴露 open/__import__，且死循环会超时。"""
    with (
        patch.dict(os.environ, {"CSGL_MODE": "edu"}),
        patch.object(config, "EDU_TIMEOUT_SECONDS", 0.05),
    ):
        environment = build_globals()
        assert "open" not in environment
        assert "__import__" not in environment
        try:
            execute("while True:\n    pass", {1: "n1"})
        except TimeoutError as exc:
            assert "超时" in str(exc)
        else:
            raise AssertionError("预期 TimeoutError")


def test_experimental_builtins() -> None:
    """实验版开放额外内建并放宽超时。"""
    with patch.dict(os.environ, {"CSGL_MODE": "experimental"}):
        environment = build_globals()
        assert "sorted" in environment and "sum" in environment
        assert config.execution_timeout() == config.EXPERIMENTAL_TIMEOUT_SECONDS


def main() -> int:
    """运行发行版模式的全部回归用例。"""
    tests = [
        test_mode_fallback,
        test_edu_blocks_advanced_nodes,
        test_standard_allows_call_node,
        test_edu_sandbox_and_timeout,
        test_experimental_builtins,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
