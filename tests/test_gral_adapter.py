"""GRAL 保守适配：线性往返、非线性提示与未知格式。"""

from __future__ import annotations

from backend.gral_adapter import NONLINEAR_MARK, export_gral, import_gral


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


def test_linear_round_trip() -> None:
    """线性流程可导出并还原为顺序边。"""
    flow = _linear_flow()
    text = export_gral(flow)
    assert "ORDER: s -> n1 -> n2 -> e" in text
    result = import_gral(text)
    assert result["ok"] is True
    restored = result["flow"]
    assert len(restored["nodes"]) == 4
    assert restored["edges"] == [
        {"from": "s", "to": "n1"},
        {"from": "n1", "to": "n2"},
        {"from": "n2", "to": "e"},
    ]
    by_id = {node["id"]: node for node in restored["nodes"]}
    assert by_id["n1"]["var"] == "a"
    assert by_id["n1"]["expr"] == "1"


def test_nonlinear_export_is_marked() -> None:
    """if 分支不能生成错误顺序，导入时明确拒绝。"""
    flow = {
        "version": "0.1",
        "nodes": [
            {"id": "s", "type": "start"},
            {"id": "i", "type": "if", "cond": "a > 0"},
            {"id": "t", "type": "print", "expr": '"yes"'},
            {"id": "f", "type": "print", "expr": '"no"'},
            {"id": "e", "type": "end"},
        ],
        "edges": [
            {"from": "s", "to": "i"},
            {"from": "i", "to": "t", "label": "true"},
            {"from": "i", "to": "f", "label": "false"},
            {"from": "t", "to": "e"},
            {"from": "f", "to": "e"},
        ],
    }
    text = export_gral(flow)
    assert NONLINEAR_MARK in text
    assert "ORDER:" not in text
    result = import_gral(text)
    assert result["ok"] is False
    assert "非线性" in result["error"]


def test_unknown_format() -> None:
    """未知文本返回结构化错误。"""
    assert import_gral("not a gral file") == {
        "ok": False,
        "error": "无法识别的 .gral 格式，请提供格式样例",
    }


def test_export_is_deterministic() -> None:
    """同一输入两次导出逐字节相等。"""
    assert export_gral(_linear_flow()) == export_gral(_linear_flow())


def main() -> int:
    """运行 GRAL 适配回归。"""
    tests = [
        test_linear_round_trip,
        test_nonlinear_export_is_marked,
        test_unknown_format,
        test_export_is_deterministic,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
