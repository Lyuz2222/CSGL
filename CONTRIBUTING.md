# 贡献指南

感谢参与 CSGL！这是一个面向计算思维教学的流程式可视化编程语言。提交前请先阅读本指南。

## 环境

- Python 3.10+
- Node.js（仅用于 Tauri CLI 与 `node --check`，前端本身不依赖 npm 包）
- Rust stable + Windows MSVC Build Tools（仅桌面端）
- Lark：`python -m pip install lark`

## 跑测试

```powershell
node --check backend/web/app.js
python -m tests.test_acceptance
python -m tests.test_input_flow
python -m tests.test_functions_and_experimental
python -m tests.test_gral_adapter
python -m tests.test_frontend_contract
cargo check --manifest-path src-tauri/Cargo.toml   # 可选，需 Rust
```

也可以：

```powershell
./scripts/run-tests.ps1
```

## 新增节点

必须保持流程图是唯一真相源，并按以下顺序修改：

1. `backend/ast_nodes.py`：定义不可变 AST 节点，继承 `ASTNode` 并携带 `node_id`。
2. `backend/ast_builder.py`：把 `.snack` 字段解析为 AST（表达式用 `_parse_expr`）。
3. `backend/codegen.py`：实现 `visit_XxxNode`，每行必须走 `emit(line, node_id)`。
4. `backend/flow_validator.py`：加入 `NODE_TYPES` 必填字段、结构规则与版本权限。
5. `backend/config.py`：如需版本限制，加入能力集合。
6. 前端 `backend/web/app.js`：`NODE_TYPES`、`DEFAULT_FIELDS`、摘要、属性面板；`index.html` 节点按钮与 `data-requires`。
7. 测试：新增或扩展 `tests/` 下的模块，至少覆盖 codegen 与 L1。
8. 文档：更新 `README.md` / `docs/ARCHITECTURE.md`。

不要直接把代码行追加到列表中；source_map 必须覆盖每一行。

## 新增设置项

```js
registerSetting({
  key: "canvas.example",
  group: "画布",
  level: "advanced",        // basic | advanced | experimental
  type: "boolean",          // boolean | select | number | text | info
  label: "示例设置",
  defaultValue: true,
  description: "说明",
  apply: (value) => { /* 立即生效 */ },
  requires: "experimental",  // 可选：版本限制
});
```

在功能处用 `getSetting("canvas.example")` 读取，或在 `apply` 中订阅。设置面板由 Schema 自动渲染，不要把控件硬编码进 HTML。补 `tests/test_frontend_contract.py` 或 DOM stub 测试。

## 新增主题

主题 JSON 至少包含：

```json
{
  "id": "my-theme",
  "name": "My Theme",
  "author": "you",
  "description": "说明",
  "category": "自定义",
  "tags": ["浅色"],
  "colors": {
    "--bg": "#ffffff",
    "--panel-bg": "#f5f5f5",
    "--text": "#1f2328",
    "--muted": "#5f6b7a",
    "--border": "#c7ccd4",
    "--grid": "#e8eaed",
    "--node-bg": "#ffffff",
    "--node-text": "#1f2328",
    "--node-border": "#0b57d0",
    "--node-selected": "#0b57d0",
    "--edge": "#30343b",
    "--edge-selected": "#0b57d0",
    "--error": "#b3261e",
    "--debug": "#b26a00",
    "--success": "#1b6b34",
    "--code-bg": "#0d1117",
    "--code-text": "#e6edf3",
    "--code-highlight": "rgba(255, 214, 0, 0.45)",
    "--accent": "#0b57d0"
  }
}
```

必须检查：节点文字、边框、连线、选中/错误/调试高亮、代码行高亮在浅色与深色背景下都可读。

## 打包三版本

```powershell
./scripts/build-releases.ps1
```

- Sidecar 使用 `python -m PyInstaller`，必须带 `--collect-all lark` 和 `--add-data "backend/grammar.lark;backend"`。
- 三个 Tauri 配置分别对应 `standard` / `edu` / `experimental`。
- 安装包精确复制到 `dist\standard`、`dist\edu`、`dist\experimental`，禁止通配符混拷。
- **不要提交** `dist/`、`src-tauri/target/`、`src-tauri/binaries/*.exe`、`*.pdb`、`*.obj`、`*.asm`、`node_modules/`、`__pycache__/`。

## 提交 PR

- 一个 PR 只做一件事。
- 说明动机、改动范围、测试命令与结果。
- 涉及 UI 时附截图或文字描述（截图放 `docs/images/`，不要临时乱码文件名）。
- 不在 PR 里提交构建产物。

## 行为准则

- 尊重他人，围绕代码与问题讨论。
- 不提交他人在先作品或未授权素材。
- 发现安全问题时先私下联系维护者，不要公开可利用细节。
