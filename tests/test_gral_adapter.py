"""Gral 适配器：子集导出、结构化错误与往返导入。"""

from __future__ import annotations

import subprocess
import tempfile
import unittest
from pathlib import Path

from backend.gral_adapter import ROUNDTRIP_HEADER, export_gral, import_gral


def _linear_flow() -> dict:
    """start -> assign -> print -> end。"""
    return {
        "version": "0.1",
        "nodes": [
            {"id": "s", "type": "start", "x": 60, "y": 80},
            {"id": "n1", "type": "assign", "x": 60, "y": 180, "var": "a", "expr": "1"},
            {"id": "n2", "type": "print", "x": 60, "y": 280, "expr": "a"},
            {"id": "e", "type": "end", "x": 60, "y": 380},
        ],
        "edges": [
            {"from": "s", "to": "n1"},
            {"from": "n1", "to": "n2"},
            {"from": "n2", "to": "e"},
        ],
    }


def _if_flow() -> dict:
    """start -> assign -> if -> 两个 print -> end。"""
    return {
        "version": "0.1",
        "nodes": [
            {"id": "s", "type": "start"},
            {"id": "a", "type": "assign", "var": "a", "expr": "1"},
            {"id": "i", "type": "if", "cond": "a > 0"},
            {"id": "t", "type": "print", "expr": "a"},
            {"id": "f", "type": "print", "expr": "0"},
            {"id": "e", "type": "end"},
        ],
        "edges": [
            {"from": "s", "to": "a"},
            {"from": "a", "to": "i"},
            {"from": "i", "to": "t", "label": "true"},
            {"from": "i", "to": "f", "label": "false"},
            {"from": "t", "to": "e"},
            {"from": "f", "to": "e"},
        ],
    }


def test_linear_export() -> None:
    """线性流程生成初始化区、node 总数、无 stmt 的 start 与 next。"""
    result = export_gral(_linear_flow())
    assert result["ok"] is True
    gral = result["gral"]
    assert gral.startswith(f"{ROUNDTRIP_HEADER}\ncreate_node(4)\n")
    assert "var a = 0" in gral
    assert "stmt(1," not in gral          # start 无 stmt
    assert "next(1, 2)" in gral
    assert 'stmt(2, "a = 1")' in gral
    assert 'stmt(3, "out_int(a)")' in gral
    assert 'stmt(4, "end()")' in gral


def test_if_export() -> None:
    """if 节点无 stmt，只生成 BOOL 三元 next。"""
    result = export_gral(_if_flow())
    assert result["ok"] is True
    gral = result["gral"]
    assert "stmt(3," not in gral
    assert "next(3, a > 0 ? " in gral
    imported = import_gral(gral)
    assert imported["ok"] is True
    assert any(node["type"] == "if" for node in imported["flow"]["nodes"])


def test_if_requires_bool_condition() -> None:
    """if 条件必须是 BOOL 表达式。"""
    flow = _if_flow()
    flow["nodes"][2]["cond"] = "1"
    result = export_gral(flow)
    assert result["ok"] is False
    assert "BOOL" in result["error"]


def test_unsupported_node_is_structured() -> None:
    """不支持的节点返回 unsupported_nodes，不生成错误文本。"""
    flow = {
        "version": "0.1",
        "nodes": [
            {"id": "s", "type": "start"},
            {"id": "l", "type": "loop", "cond": "True"},
            {"id": "e", "type": "end"},
        ],
        "edges": [
            {"from": "s", "to": "l"},
            {"from": "l", "to": "e", "label": "exit"},
            {"from": "l", "to": "s", "label": "body"},
        ],
    }
    result = export_gral(flow)
    assert result["ok"] is False
    assert result["unsupported_nodes"] == ["loop"]
    assert "暂不支持节点" in result["error"]


def test_function_and_experimental_nodes_unsupported() -> None:
    """函数与实验节点都在 unsupported 列表中。"""
    flow = _linear_flow()
    flow["nodes"].insert(2, {"id": "f", "type": "func_def", "name": "f", "params": []})
    flow["nodes"].insert(3, {"id": "x", "type": "list_create", "var": "items", "items": []})
    flow["edges"] = [
        {"from": "s", "to": "f"},
        {"from": "f", "to": "x"},
        {"from": "x", "to": "n1"},
        {"from": "n1", "to": "n2"},
        {"from": "n2", "to": "e"},
    ]
    result = export_gral(flow)
    assert result["ok"] is False
    assert result["unsupported_nodes"] == ["func_def", "list_create"]


def test_string_expression_is_rejected() -> None:
    """字符串 print 不能导出到当前 Gral 子集。"""
    flow = _linear_flow()
    flow["nodes"][2]["expr"] = '"hello"'
    result = export_gral(flow)
    assert result["ok"] is False
    assert "字符串" in result["error"]


def test_negative_and_overflow_literals() -> None:
    """一元负号与超过 INT32_MAX 的字面量都有明确错误。"""
    negative = _linear_flow()
    negative["nodes"][2]["expr"] = "-5"
    result = export_gral(negative)
    assert result["ok"] is False
    assert "一元负号" in result["error"]

    overflow = _linear_flow()
    overflow["nodes"][2]["expr"] = "2147483648"
    result = export_gral(overflow)
    assert result["ok"] is False
    assert "INT32_MAX" in result["error"]


def test_round_trip() -> None:
    """导出格式可以往返导入。"""
    exported = export_gral(_linear_flow())
    imported = import_gral(exported["gral"])
    assert imported["ok"] is True
    types = [node["type"] for node in imported["flow"]["nodes"]]
    assert types == ["start", "assign", "print", "end"]
    assert len(imported["flow"]["edges"]) == 3


def test_real_graly_source_is_rejected() -> None:
    """真实 Graly 源码不做伪解析。"""
    result = import_gral('create_node(1)\nstmt(1, "end()")\n')
    assert result["ok"] is False
    assert "暂不支持直接导入完整 Graly 源码" in result["error"]


def test_unknown_format() -> None:
    """未知文本返回结构化错误。"""
    assert import_gral("not a gral file") == {
        "ok": False,
        "error": "无法识别的 .gral 格式，请提供格式样例",
    }


def test_export_is_deterministic() -> None:
    """同一输入两次导出逐字节相等。"""
    assert export_gral(_linear_flow()) == export_gral(_linear_flow())


def test_graly_cli_if_available() -> None:
    """若提供 Graly.exe，则验证导出的 .gral 能被其接受。"""
    graly = (
        Path(__file__).resolve().parent.parent
        / "integrations"
        / "gral"
        / "bin"
        / "Graly.exe"
    )
    if not graly.exists():
        raise unittest.SkipTest("Graly.exe 不存在")
    exported = export_gral(_linear_flow())
    assert exported["ok"] is True
    with tempfile.TemporaryDirectory() as directory:
        path = Path(directory) / "flow.gral"
        path.write_text(exported["gral"], encoding="utf-8")
        result = subprocess.run(
            [str(graly), str(path), "-cpp"],
            cwd=directory,
            capture_output=True,
            text=True,
            timeout=60,
        )
        assert result.returncode == 0, result.stderr or result.stdout


def main() -> int:
    """运行 Gral 适配器回归。"""
    tests = [
        test_linear_export,
        test_if_export,
        test_if_requires_bool_condition,
        test_unsupported_node_is_structured,
        test_function_and_experimental_nodes_unsupported,
        test_string_expression_is_rejected,
        test_negative_and_overflow_literals,
        test_round_trip,
        test_real_graly_source_is_rejected,
        test_unknown_format,
        test_export_is_deterministic,
        test_graly_cli_if_available,
    ]
    for test in tests:
        try:
            test()
        except unittest.SkipTest as exc:
            print(f"SKIP {test.__name__}: {exc}")
        else:
            print(f"PASS {test.__name__}")
    print("全部用例通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
