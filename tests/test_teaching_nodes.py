"""新增教学节点的 AST、codegen 与 L1 校验回归。"""

from __future__ import annotations

import io
from contextlib import redirect_stdout

from backend.ast_builder import build_ast
from backend.codegen import generate
from backend.error_mapper import run_generated
from backend.flow_validator import validate_flow
from backend.main import _codegen_snack, _run_snack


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


def test_input_codegen() -> None:
    """input 节点生成 var = input("prompt")。"""
    flow = _flow(
        [{"id": "n1", "type": "input", "var": "name", "prompt": "请输入姓名"}]
    )
    code = generate(build_ast(flow)).code
    assert 'name = input("请输入姓名")' in code


def test_math_codegen() -> None:
    """math 节点生成带括号的二元运算。"""
    flow = _flow(
        [
            {
                "id": "n1",
                "type": "math",
                "var": "total",
                "left": "a + 1",
                "op": "*",
                "right": "b",
            }
        ]
    )
    code = generate(build_ast(flow)).code
    assert "total = (a + 1) * (b)" in code


def test_list_nodes_codegen() -> None:
    """list_append 与 list_get 生成列表操作。"""
    flow = _flow(
        [
            {
                "id": "n1",
                "type": "list_append",
                "list_name": "items",
                "value": '"apple"',
            },
            {
                "id": "n2",
                "type": "list_get",
                "list_name": "items",
                "index": "0",
                "var": "first",
            },
        ]
    )
    code = generate(build_ast(flow)).code
    assert 'items.append("apple")' in code
    assert "first = items[0]" in code


def test_math_executes() -> None:
    """math 节点可端到端执行并输出结果。"""
    flow = _flow(
        [
            {"id": "n1", "type": "assign", "var": "a", "expr": "1"},
            {
                "id": "n2",
                "type": "math",
                "var": "total",
                "left": "a",
                "op": "+",
                "right": "2",
            },
            {"id": "n3", "type": "print", "expr": "total"},
        ]
    )
    generated = generate(build_ast(flow))
    buffer = io.StringIO()
    with redirect_stdout(buffer):
        run_generated(generated)
    assert buffer.getvalue().strip() == "3"


def test_codegen_response_contains_code_and_source_map() -> None:
    """代码预览接口返回 code 与 source_map。"""
    flow = _flow([{"id": "n1", "type": "print", "expr": '"hi"'}])
    result = _codegen_snack(flow)
    assert result["success"] is True
    assert result["code"].strip() == 'print("hi")'
    assert result["source_map"]


def test_run_response_contains_code_and_source_map() -> None:
    """执行接口同样携带 code 与 source_map。"""
    flow = _flow([{"id": "n1", "type": "print", "expr": '"hi"'}])
    result = _run_snack(flow)
    assert result["success"] is True
    assert result["output"].strip() == "hi"
    assert result["code"].strip() == 'print("hi")'
    assert result["source_map"]


def test_missing_fields_are_l1() -> None:
    """新节点缺少必填字段时返回结构化 L1 错误。"""
    flow = _flow([{"id": "n1", "type": "input", "var": "name"}])
    issues = validate_flow(flow)
    assert any(
        issue.code == "MISSING_FIELD" and "prompt" in issue.message
        for issue in issues
    )


def test_invalid_math_op_is_l1() -> None:
    """math 节点的 op 必须在允许集合内。"""
    flow = _flow(
        [
            {
                "id": "n1",
                "type": "math",
                "var": "x",
                "left": "1",
                "op": "**",
                "right": "2",
            }
        ]
    )
    issues = validate_flow(flow)
    assert any(
        issue.code == "INVALID_FIELD" and "op" in issue.message
        for issue in issues
    )


def main() -> int:
    """运行新增教学节点的全部回归用例。"""
    tests = [
        test_input_codegen,
        test_math_codegen,
        test_list_nodes_codegen,
        test_math_executes,
        test_codegen_response_contains_code_and_source_map,
        test_run_response_contains_code_and_source_map,
        test_missing_fields_are_l1,
        test_invalid_math_op_is_l1,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
