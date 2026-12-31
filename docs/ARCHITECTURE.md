# CSGL 架构说明

## 1. 设计原则

1. **流程图是唯一真相源**：`.snack` 文件描述节点与边；生成的 Python 只是只读调试视图，不落盘、不编辑。
2. **表达式不画图**：表达式一律是节点内的文本，由 `expr_parser` 解析。
3. **确定性代码生成**：拓扑遍历 + 同层节点 id 字典序；同一输入两次输出逐字节相等。
4. **节点级可追溯**：每个 AST 节点携带 `node_id`，codegen 每行经 `emit(line, node_id)` 记录 `source_map`。
5. **同一代码库、多发行版**：通过 `CSGL_MODE` 与 Tauri 配置覆盖区分，不复制代码。

## 2. 目录结构

```text
backend/
  config.py         发行版模式与沙盒/超时配置
  flow_loader.py    读取 .snack（JSON）与顶层结构检查
  flow_validator.py L1 流程校验（返回结构化错误列表）
  ast_nodes.py      AST 节点契约（全部携带 node_id）
  ast_builder.py    流程字典 -> AST
  expr_parser.py    Lark 表达式解析（L2）
  grammar.lark      表达式语法
  codegen.py        AST -> 确定性 Python + source_map
  executor.py       内存执行器（白名单内建 + 超时）
  error_mapper.py   Python 异常 -> 节点级中文错误（L3/L4）
  main.py           CLI 与 Web HTTP 服务
  sidecar_main.py   Tauri Sidecar HTTP 入口（CORS/Token）
  web/              原生 HTML/CSS/JS 画布（唯一前端真相源）
src-tauri/          Tauri v2 Rust 外壳、三套发行配置
docs/               架构与报错契约
examples/           示例 .snack
tests/              Python 回归与验收
scripts/            打包与维护脚本
```

## 3. 数据流

```mermaid
flowchart TD
    A[".snack JSON"] --> B[flow_loader]
    B --> C[flow_validator / L1]
    C --> D[ast_builder]
    E[expr_parser / L2] <--> D
    D --> F["Program(AST)"]
    F --> G[codegen]
    G --> H["GeneratedCode(code, source_map)"]
    H --> I[executor]
    I --> J[error_mapper / L3-L4]
    H --> K["/api/codegen 代码预览"]
```

- Web 画布：`backend/web/app.js` 维护内存中的 `.snack` 形态，POST 到 `/api/run`（Web）或 `/api/execute`（Sidecar）。
- 代码预览：POST `/api/codegen`，只做 `_prepare_program` + `generate`，不执行。
- 执行：`/api/run` / `/api/execute` 返回 `{success, output, code, source_map}`。

## 4. `.snack` Schema

```json
{
  "version": "0.1",
  "nodes": [
    { "id": "n1", "type": "start", "x": 60, "y": 80 },
    { "id": "n2", "type": "assign", "x": 60, "y": 180, "var": "a", "expr": "1" },
    { "id": "n3", "type": "if", "x": 60, "y": 280, "cond": "a > 0" },
    { "id": "n4", "type": "end", "x": 60, "y": 380 }
  ],
  "edges": [
    { "from": "n1", "to": "n2" },
    { "from": "n2", "to": "n3" },
    { "from": "n3", "to": "n4", "label": "true" },
    { "from": "n3", "to": "n4", "label": "false" }
  ]
}
```

- `id` 全局唯一；`x/y` 仅用于画布，后端忽略。
- `if` 出边必须有 `true`/`false`；`loop` 出边必须有 `body`/`exit`，且 `body` 能回到自身。
- 带表达式的节点可带 `expr_lines`，表示表达式在节点文本中的起始行号（默认 1）。
- **视口 pan/zoom、惯性速度、动画状态是纯 UI 状态，不写入 schema。**

## 5. AST 与 Source Map

`ast_nodes.py` 定义不可变 dataclass：

- `ASTNode(node_id)` 为基类；
- `Expression(node_id, source, tree)` 保存原文与 Lark 语法树；
- 具体节点如 `AssignNode(var, expr)`、`IfNode(cond)`、`InputNode(var, prompt)`、`MathNode(var, left, op, right)`、`ListAppendNode(list_name, value)`、`ListGetNode(var, list_name, index)`。

`codegen.py` 的 `emit(line, node_id)` 同时写入：

```python
self._lines.append(line)
self._source_map[len(self._lines)] = node_id
```

因此 `len(source_map) == len(lines)`。`error_mapper` 从 traceback 取 `<csgl>` 帧的 `tb_lineno`，再查 `source_map` 得到节点。

## 6. 多版本配置

`backend/config.py` 读取 `CSGL_MODE`：

- `standard`：现有白名单沙盒，无额外超时；
- `edu`：白名单沙盒 + 3 秒超时 + 高级节点拦截；
- `experimental`：白名单扩展 + 10 秒超时。

Tauri 侧：

- `src-tauri/tauri.conf.json` 为基配置；
- `tauri.standard.conf.json` / `tauri.edu.conf.json` / `tauri.experimental.conf.json` 只覆盖 `productName` 与 `identifier`；
- 通过 `npx tauri build --config <file>` 合并；
- Rust 用 `option_env!("CSGL_MODE")` 固化构建模式，并通过 `current_mode` 命令传给前端；
- Sidecar 通过 `CSGL_MODE` 环境变量获得同一模式。

## 7. 桌面端进程模型

1. Tauri 启动，生成 UUID Token。
2. `tauri-plugin-shell` 解析 Sidecar 路径并启动 `csgl-server.exe`，注入 `CSGL_AUTH_TOKEN` 与 `CSGL_MODE`。
3. Sidecar 监听 `127.0.0.1`，在 stdout 打印 `CSGL_SIDECAR_PORT=<port>`。
4. Rust 异步读取 stdout，5 秒超时，解析端口后 `emit("sidecar-ready", port)`。
5. 前端通过 `invoke("sidecar_port")` / 事件拿到端口，通过 `invoke("sidecar_token")` 拿到 Token。
6. 窗口关闭或应用退出时，Rust 用 `taskkill /T /PID` 结束整个进程树。

## 8. 构建与测试

- Python 测试：`python -m tests.test_acceptance` 等。
- Sidecar 打包：PyInstaller onefile。
- Tauri 打包：`npx tauri build --bundles nsis`。
- 三版本：`scripts/build-releases.ps1`。

测试层次：

- 单元/回归：确定性 codegen、source_map 完整性、表达式定位、运行时映射。
- HTTP：静态资源、`/api/run`、`/api/codegen`、CORS/Token。
- 模式：`tests/test_modes.py`。
- 验收：A1-A6。

## 9. 前端布局与主题（v0.6.0）

前端保持原生 HTML/CSS/JS + SVG，无框架依赖；实现仍集中在 `index.html`、`app.js`、`style.css`。

- **经典 IDE 壳层**：`#app` 使用 CSS Grid 划分为 `#menubar`（文件/编辑/查看/运行/工具/设置/帮助）、`#toolbar`、左侧 `#palette`（节点库，分为基础/输入输出/运算与列表/自定义函数/实验节点五个可折叠分组）、中间 `#workspace`（`flow.snack / 画布` 标签与 `#canvas`）、右侧 `#inspector`（属性与删除节点/连接线）以及底部 `#status-bar`。
- **底部停靠面板**：`#dock` 含“输出 / 错误列表 / 调试与变量监视 / 生成代码预览”四个 Tab，`#dock-resizer` 调整 `--dock-height`，`setDockCollapsed()` 切换 `dock-collapsed`。画布尺寸由 `resizeCanvas()` 重新同步，调试与错误列表不会盖住画布。
- **代码预览**：`#code-modal` 保留原非模态代码抽屉与逐行 DOM 结构；可由工具栏/菜单在底部“生成代码预览”Tab 与独立代码抽屉之间切换。节点/代码行高亮仍走 `highlightNode` 与 `syncCodeHighlight`。
- **主题系统**：`THEME_LIBRARY`（`app.js`）内置 16 套主题；三版本默认均为 `devcpp`。`applyTheme()` 写入 `<html data-theme>` 与完整 CSS 变量，`--ui-font-family`、`--ui-font-size` 全局作用于界面；用户选择写入 `localStorage["csgl-theme"]` 并优先于默认值。`renderThemeMarket()` 及主题 JSON 导入导出/自定义主题逻辑不变。
- **经典样式与可读性**：`style.css` 为 `devcpp` 定义经典 Windows 灰（面板 `#F0F0F0`）、3D 边框、白色网格画布、等宽代码字体与语法颜色；其他主题只读取各自变量。颜色不写死进 JS，SVG 通过 CSS 类及 `var(--...)` 连接主题。界面默认字号 14px，节点/代码/状态栏均保持投影可读。
- **不变量**：此版本没有修改 AST、codegen、`error_mapper`、`gral_adapter` 及其后端契约；三版本节点可见性与 L1 权限仍在 `applyMode()`/后端校验中执行。教育版隐藏自定义函数与实验节点，标准版允许自定义函数但不允许实验节点，实验版全部允许。
- **测试**：`tests/test_frontend_contract.py` 验证经典布局 DOM 钩子、主题变量/默认值/持久化与真实函数；`tests/theme_dom_stub.mjs` 在 Node 内置 DOM/localStorage stub 中验证 16 主题、三模式默认、切换持久化、设置存取与损坏数据回退。
