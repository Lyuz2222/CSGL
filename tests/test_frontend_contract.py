"""前端节点库与版本能力矩阵的静态契约。"""

from __future__ import annotations

from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
_APP = (_ROOT / "backend" / "web" / "app.js").read_text(encoding="utf-8")
_HTML = (_ROOT / "backend" / "web" / "index.html").read_text(encoding="utf-8")

_FUNCTION_NODES = ("func_def", "return", "call_func")
_EXPERIMENTAL_NODES = (
    "for_range",
    "break_node",
    "continue_node",
    "list_create",
    "list_set",
    "list_len",
    "list_pop",
    "list_sort",
    "list_slice",
    "dict_create",
    "dict_set",
    "dict_get",
    "dict_has",
    "math_advanced",
    "string_op",
    "type_convert",
    "assert_node",
)


def test_capability_matrix() -> None:
    """三版本能力矩阵与后端约定一致。"""
    assert "standard: { functions: true, experimental: false, gral: true }" in _APP
    assert "edu: { functions: false, experimental: false, gral: false }" in _APP
    assert "experimental: { functions: true, experimental: true, gral: true }" in _APP


def test_palette_requirements() -> None:
    """函数节点标记 function，实验节点标记 experimental。"""
    for name in _FUNCTION_NODES:
        assert f'data-type="{name}" data-requires="function"' in _HTML
    for name in _EXPERIMENTAL_NODES:
        assert f'data-type="{name}" data-requires="experimental"' in _HTML
    assert 'data-requires="gral"' in _HTML


def test_node_types_registered() -> None:
    """所有新节点都进入前端 NODE_TYPES。"""
    for name in (*_FUNCTION_NODES, *_EXPERIMENTAL_NODES):
        assert f"{name}: {{ label:" in _APP


def test_no_native_prompt() -> None:
    """属性编辑不再使用原生 prompt。"""
    assert "window.prompt" not in _APP


def main() -> int:
    """运行前端静态契约用例。"""
    tests = [
        test_capability_matrix,
        test_palette_requirements,
        test_node_types_registered,
        test_no_native_prompt,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
