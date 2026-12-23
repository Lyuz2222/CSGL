"""前端节点库与版本能力矩阵的静态契约。"""

from __future__ import annotations

from pathlib import Path

_ROOT = Path(__file__).resolve().parent.parent
_APP = (_ROOT / "backend" / "web" / "app.js").read_text(encoding="utf-8")
_HTML = (_ROOT / "backend" / "web" / "index.html").read_text(encoding="utf-8")
_CSS = (_ROOT / "backend" / "web" / "style.css").read_text(encoding="utf-8")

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


def test_theme_system() -> None:
    """四个主题、默认映射与主题选择控件都存在。"""
    for theme in ("candy", "classroom", "dark", "high-contrast"):
        assert f'[data-theme="{theme}"]' in _CSS
    assert 'id="theme-select"' in _HTML
    assert 'edu: "classroom"' in _APP
    assert 'standard: "candy"' in _APP
    assert 'experimental: "dark"' in _APP
    assert "localStorage.setItem(\"csgl-theme\"" in _APP


def test_settings_and_theme_market_hooks() -> None:
    """声明式设置与外观市场的基础钩子存在。"""
    assert "registerSetting" in _APP
    assert "SETTINGS_SCHEMA" in _APP
    assert "renderSettings" in _APP
    assert "renderThemeMarket" in _APP
    assert _APP.count("makeTheme(") >= 13
    for variable in (
        "--bg", "--panel-bg", "--text", "--muted", "--border", "--grid",
        "--node-bg", "--node-text", "--node-border", "--node-selected",
        "--edge", "--edge-selected", "--error", "--debug", "--success",
        "--code-bg", "--code-text", "--code-highlight", "--accent",
    ):
        assert f'"{variable}"' in _APP
    for element_id in (
        "settings-panel", "settings-search", "settings-list",
        "theme-search", "theme-grid", "theme-import", "theme-export",
    ):
        assert f'id="{element_id}"' in _HTML


def test_v05_engineering_hooks() -> None:
    """草稿隔离、最近文件与错误列表钩子存在。"""
    assert 'id="recent-files"' in _HTML
    assert 'id="error-list"' in _HTML
    assert 'id="settings-panel"' in _HTML
    assert "csgl-draft-" in _APP
    assert "recordRecent" in _APP
    assert "addErrorEntry" in _APP


def test_ide_layout_hooks() -> None:
    """顶部工具栏、状态栏、抽屉式代码预览与标签页都存在。"""
    for element_id in (
        "toolbar",
        "status-bar",
        "theme-select",
        "toggle-palette",
        "toggle-inspector",
    ):
        assert f'id="{element_id}"' in _HTML
    assert '<aside id="code-modal" class="code-drawer"' in _HTML
    assert "inspector-tab" in _HTML and "inspector-panel" in _HTML


def main() -> int:
    """运行前端静态契约用例。"""
    tests = [
        test_capability_matrix,
        test_palette_requirements,
        test_node_types_registered,
        test_no_native_prompt,
        test_theme_system,
        test_settings_and_theme_market_hooks,
        test_v05_engineering_hooks,
        test_ide_layout_hooks,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
