"""前端节点库、经典布局与主题/设置运行时的契约。"""

from __future__ import annotations

import shutil
import subprocess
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
    """旧主题保留，devcpp 成为三版本默认主题。"""
    for theme in ("devcpp", "candy", "classroom", "dark", "high-contrast"):
        assert f'[data-theme="{theme}"]' in _CSS
    assert 'id="theme-select"' in _HTML
    assert 'const DEFAULT_THEME = {\n  standard: "devcpp",\n  edu: "devcpp",\n  experimental: "devcpp",\n};' in _APP
    assert 'makeTheme("devcpp", "Dev-C++ 经典"' in _APP
    assert "localStorage.setItem(\"csgl-theme\"" in _APP
    for variable in (
        "--bevel-light", "--bevel-shadow", "--bevel-dark", "--bevel-darker",
        "--menu-highlight", "--menu-highlight-text", "--ui-font-family",
        "--ui-font-size", "--code-font-family", "--code-keyword",
        "--code-string", "--code-comment",
    ):
        assert variable in _CSS

    theme_start = _APP.index('makeTheme("devcpp"')
    theme_block = _APP[theme_start:_APP.index('makeTheme("candy"', theme_start)]
    for color in (
        '"--bg": "#ffffff"', '"--panel-bg": "#f0f0f0"', '"--text": "#000000"',
        '"--node-selected": "#0a246a"', '"--code-bg": "#ffffff"',
        '"--code-text": "#000000"', '"--code-highlight": "#cce4ff"',
    ):
        assert color in theme_block
    assert 'apply: (value) => {\n      if (value) applyTheme(value, true);\n    },' in _APP
    assert 'setSetting("appearance.theme", themeSelect.value)' in _APP
    assert 'localStorage.setItem("csgl-theme", theme.id)' in _APP


def test_settings_and_theme_market_hooks() -> None:
    """声明式设置与外观市场的基础钩子存在。"""
    assert "registerSetting" in _APP
    assert "SETTINGS_SCHEMA" in _APP
    assert "renderSettings" in _APP
    assert "renderThemeMarket" in _APP
    assert _APP.count("makeTheme(") >= 14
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


def test_classic_ide_layout_hooks() -> None:
    """Dev-C++ 风格布局的菜单、工具栏、三栏、底部 Tab 与状态栏钩子。"""
    for element_id in (
        "menubar", "file-menu", "edit-menu", "view-menu", "run-menu",
        "tools-menu", "settings-menu", "help-menu",
        "toolbar", "new-button", "import-label", "export-button", "import-input",
        "import-txt-button", "export-txt-button", "validate-button", "run-button",
        "debug-run", "debug-stop", "code-button", "settings-button", "theme-select",
        "mode-badge", "version-badge", "toggle-palette", "toggle-inspector",
        "palette", "palette-collapse", "workspace", "editor-tabs", "canvas-wrap",
        "canvas", "bottom-dock", "dock-resize-handle", "dock-collapse", "dock-body",
        "panel-output", "panel-errors", "panel-debug", "code-modal",
        "inspector", "inspector-collapse", "panel-props", "panel-files",
        "delete-node-button", "status-bar", "status-mode", "status-selection",
        "status-debug", "status-zoom", "status-version", "status-ci",
    ):
        assert f'id="{element_id}"' in _HTML
    for label in ("文件", "编辑", "查看", "运行", "工具", "设置", "帮助"):
        assert f">{label}</button>" in _HTML
    for action in ("新建", "打开", "保存", "导入", "导出", "校验", "运行", "调试运行", "停止", "生成代码", "主题"):
        assert f"<span>{action}</span>" in _HTML or f">{action}</label>" in _HTML
    for section in ("basics", "io", "operators", "functions", "experimental"):
        assert f'data-section="{section}"' in _HTML
    for target in ("panel-output", "panel-errors", "panel-debug", "code-modal"):
        assert f'data-dock-target="{target}"' in _HTML
    assert 'role="menubar"' in _HTML
    assert "flow.snack" in _HTML
    for hook in (
        "#menubar", "#toolbar", "#palette", "#workspace", "#bottom-dock",
        "#inspector", "#status-bar", ".menubar-trigger", ".toolbar-field",
        ".file-label", ".palette-section", ".dock-tab", ".property-group",
    ):
        assert hook in _CSS
    assert '<aside id="code-modal" class="code-drawer"' in _HTML
    assert "inspector-tab" in _HTML and "inspector-panel" in _HTML
    assert "function showDockPanel" in _APP
    assert "function addErrorEntry" in _APP
    assert "function updateDebugPanel" in _APP
    assert "function openCodeModal" in _APP
    assert "function applyMode" in _APP
    assert 'initTheme();' in _APP and 'applyMode();' in _APP


def test_theme_runtime_dom_stub() -> None:
    """用真实主题/设置函数 + 最小 DOM stub 验证默认主题、切换与持久化。"""
    node = shutil.which("node")
    assert node, "需要 Node.js 运行主题 DOM stub 运行时测试"
    script = _ROOT / "tests" / "theme_dom_stub.mjs"
    result = subprocess.run(
        [node, str(script)],
        cwd=str(_ROOT),
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    assert result.returncode == 0, (
        f"theme DOM stub 测试失败（exit {result.returncode}）\n"
        f"stdout:\n{result.stdout}\nstderr:\n{result.stderr}"
    )
    for name in (
        "PASS testDefaultsInEveryMode",
        "PASS testThemeSwitchAndPersistence",
        "PASS testThemeCatalogAndVariables",
        "PASS testSettingsRoundTrip",
        "PASS testSettingsCorruptionAndVersionFallback",
    ):
        assert name in result.stdout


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
        test_classic_ide_layout_hooks,
        test_theme_runtime_dom_stub,
    ]
    for test in tests:
        test()
        print(f"PASS {test.__name__}")
    print(f"{len(tests)} 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
