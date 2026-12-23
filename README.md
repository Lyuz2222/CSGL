# CSGL / 休闲小零食通用语言

> **流程图即程序。** 用画布表达控制流，用节点内的文本表达逻辑。

CSGL（Casual Snack General-purpose Language）是一套面向中小学计算思维培养的流程式可视化编程语言。它试图解决两个常见痛点：Scratch 偏“玩具化”、难以过渡到真实代码；而直接写 Python 又容易在语法错误中受挫。CSGL 用流程图作为唯一真相源，在节点里写表达式，由后端编译为 Python 并映射回具体节点。

[架构说明](docs/ARCHITECTURE.md) · [报错契约](docs/ERROR_CONTRACT.md) · [安装包回归清单](docs/RELEASE_REGRESSION.md) · [贡献指南](CONTRIBUTING.md) · [变更日志](CHANGELOG.md)

> 截图/GIF 占位：界面图片统一放到 `docs/images/`，请勿提交临时乱码文件名或未脱敏截图。

## 核心特性

- **正交折线画布**：节点从上、下、左、右四边引出连线，自动生成水平/垂直折线。
- **磁吸吸附**：拖拽连线时靠近目标节点边框会自动吸附并高亮，可随时关闭。
- **节点级四层报错**：L1 流程校验、L2 表达式语法、L3 Python 运行时、L4 内部错误。
- **AST + Source Map**：每个 AST 节点携带 `node_id`，生成代码的每一行都能反向映射到节点。
- **Python 代码预览**：查看生成代码，并在点击画布节点时高亮对应代码行。
- **输入节点联动**：执行到 `input` 节点时由画布弹窗收集输入，后端按顺序注入，不阻塞 stdin。
- **撤销 / 重做**：支持 `Ctrl+Z`、`Ctrl+Y` / `Ctrl+Shift+Z` 与界面按钮。
- **调试运行**：单步执行、播放/暂停、执行轨迹与变量监视，并与代码预览行高亮联动。
- **多版本发行**：同一套代码产出 Standard、Education、Experimental 三个版本。
- **可切换美术风格**：classroom / candy / dark / high-contrast，按版本给默认主题。
- **极简依赖**：Python 3.10+，仅标准库 + [Lark](https://github.com/lark-parser/lark)；前端为原生 HTML/CSS/JS。

## 架构

```mermaid
flowchart LR
    A[.snack JSON] --> B[flow_loader]
    B --> C[flow_validator / L1]
    C --> D[ast_builder]
    E[expr_parser / L2] <--> D
    D --> F[codegen + source_map]
    F --> G[executor]
    G --> H[error_mapper / L3-L4]
    F --> I[代码预览 /api/codegen]
    J[Tauri WebView] --> K[Python Sidecar]
    K --> A
```

更完整的目录、数据流与 schema 说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，报错契约见 [docs/ERROR_CONTRACT.md](docs/ERROR_CONTRACT.md)。

## 三个版本

| 版本 | `CSGL_MODE` | 定位 | 差异 |
|---|---|---|---|
| Standard | `standard` | 开发者/通用 | 白名单沙盒、自定义函数；禁止实验节点 |
| Education | `edu` | 中小学课堂 | 严格白名单沙盒、3 秒超时、禁止自定义函数与实验节点、绿色徽章 |
| Experimental | `experimental` | 尝鲜/验证 | 10 秒超时、额外内建函数、自定义函数与全部实验节点、红色警告徽章 |

模式通过构建期 `CSGL_MODE` 注入 Rust，再由 Rust 传给 Sidecar 和前端。

## 界面与主题

- IDE 式布局：顶部工具栏、左侧可折叠节点库、中间画布、右侧“属性 / 调试 / 文件”标签页、底部状态栏。
- 内置 15 套主题（Candy、Classroom、Dark Geek、High Contrast、Solarized、Nord、Dracula、Catppuccin、Tokyo Night、Monokai、Paper、Neon、Sakura、Ocean、Matrix 等），并带本地“外观市场”卡片预览、搜索、分类与收藏。
- 主题由 `<html data-theme="...">` 与 CSS 变量驱动；手动选择会写入 `localStorage`，下次启动优先使用用户选择。
- 设置面板由声明式 Schema 自动渲染，支持搜索、级别筛选、恢复默认以及设置 JSON 导入/导出。

## 安装与运行

### 从 GitHub Releases 安装

从 [Releases](https://github.com/Lyuz2222/CSGL/releases) 下载对应版本的安装包：

- `CSGL_*_x64-setup.exe`：标准版
- `CSGL Education_*_x64-setup.exe`：教育版
- `CSGL Experimental_*_x64-setup.exe`：实验版

### 本地开发

要求 Python 3.10+、Node.js、Rust（`x86_64-pc-windows-msvc`）与 MSVC Build Tools。

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
python -m pip install -e .
python -m pip install lark

# 纯 Web 画布
snack serve

# 桌面端（需要 Tauri CLI）
npm install
npx tauri dev
```

`snack` 命令不在 PATH 时可用 `python -m backend ...`。

### 打包桌面端

```powershell
# 1) 打包 Python Sidecar
pyinstaller --noconfirm --clean --onefile `
  --name csgl-server-x86_64-pc-windows-msvc `
  --paths . --collect-all lark `
  --add-data "backend/grammar.lark;backend" `
  --distpath src-tauri/binaries backend/sidecar_main.py

# 2) 打包 Tauri
npx tauri build --bundles nsis
```

三个版本一起打包：

```powershell
./scripts/build-releases.ps1
```

## 快速开始

```bash
snack run examples/hello.snack
# 你好，CSGL！

snack run examples/grade.snack
# 及格

snack run examples/calc.snack --show-code
# 打印生成的 Python 与 source_map
```

节点类型：

| `type` | 中文 | 必需属性 |
|---|---|---|
| `start` / `end` | 开始 / 结束 | 无 |
| `assign` | 赋值 | `var`、`expr` |
| `print` | 打印 | `expr` |
| `if` | 如果 | `cond`；出边 `true/false` |
| `loop` | 循环 | `cond`；出边 `body/exit` |
| `call` | 调用 | `func`、`args` |
| `input` | 输入 | `var`、`prompt` |
| `math` | 运算 | `var`、`left`、`op`、`right` |
| `list_append` | 列表追加 | `list_name`、`value` |
| `list_get` | 列表取值 | `list_name`、`index`、`var` |
| `comment` | 注释 | `text` |

自定义函数（`standard` / `experimental`）：`func_def`（`name`、`params` 字符串数组）、`return`（可选 `expr`）、`call_func`（`func`、`args`、可选 `var`）。

实验节点（仅 `experimental`）：`for_range`、`break_node`、`continue_node`、`list_create`、`list_set`、`list_len`、`list_pop`、`list_sort`、`list_slice`、`dict_create`、`dict_set`、`dict_get`、`dict_has`、`math_advanced`、`string_op`、`type_convert`、`assert_node`。前端会按版本自动隐藏不可用节点。

### 文本与 GRAL 交换

- **.txt**：内容就是完整的 `.snack` JSON，只是后缀不同，可无损往返。
- **.gral**：导出可无损映射的 CSGL 子集（`start`、`end`、`assign`、`print`、`input`(int)、`if`），使用 `// CSGL-GRAL v1` 往返格式；完整 Graly 源码暂不支持直接导入。Gral 运行时只有 INT/BOOL，字符串、`out_char`、`loop`、函数与实验节点会返回 unsupported。Windows 下请使用 ASCII 临时路径，当前 Graly 对中文路径不可用。
- `Graly.exe` 与编译产物不随仓库分发；若放在 `integrations/gral/bin/Graly.exe`，可选集成测试会自动运行，否则跳过。

### `.snack` 示例

```json
{
  "version": "0.1",
  "nodes": [
    { "id": "n1", "type": "start", "x": 80, "y": 40 },
    { "id": "n2", "type": "print", "x": 80, "y": 140, "expr": "\"hi\"" },
    { "id": "n3", "type": "end", "x": 80, "y": 240 }
  ],
  "edges": [
    { "from": "n1", "to": "n2" },
    { "from": "n2", "to": "n3" }
  ]
}
```

> 架构约定：视口位置（pan）与缩放（zoom）属于纯 UI 状态，严禁写入 `.snack` 文件的 schema 中，以保持流程图数据与视图分离。

## 四层报错契约

| 层级 | 负责模块 | 内容 | 示例 |
|---|---|---|---|
| L1 | `flow_validator` | 流程结构 | 无开始节点、缺少分支、循环体逃逸 |
| L2 | `expr_parser` | 表达式语法 | 括号不匹配、非法 token，带节点与列号 |
| L3 | `error_mapper` | Python 运行时 | 变量未定义、除零、类型错误、下标越界 |
| L4 | `error_mapper` / CLI | CSGL 内部错误 | 不伪装成用户错误，保留生成代码上下文 |

错误信息统一为中文，尽量包含 `node_id` 与生成代码行号。详见 [docs/ERROR_CONTRACT.md](docs/ERROR_CONTRACT.md)。

## 测试

```bash
python -m tests.test_week3
python -m tests.test_week4
python -m tests.test_week5
python -m tests.test_serve
python -m tests.test_teaching_nodes
python -m tests.test_input_flow
python -m tests.test_functions_and_experimental
python -m tests.test_debug_trace
python -m tests.test_frontend_contract
python -m tests.test_modes
python -m tests.test_acceptance
```

`tests.test_acceptance` 覆盖 A1-A6：确定性代码生成、非法流程拦截、表达式定位、运行时错误映射、CLI 退出码、示例可执行。

## 安全说明

- **教育版沙盒**：执行环境只暴露白名单内建函数，不提供 `open`、`__import__` 等能力。
- **执行超时**：教育版 3 秒，实验版 10 秒，标准版不额外限制。
- **Token 鉴权**：桌面端 Sidecar 使用一次性随机 Token，仅本机进程通信。
- **不要运行不可信的 `.snack`**：Python `exec` 不是严格的安全沙箱，标准版/实验版尤其如此。
- 桌面端只监听 `127.0.0.1`，但仍建议在可信网络与可信文件中使用。

## 面向信息课教师

- 先用 `hello` / `grade` 示例讲“顺序、分支、循环”，再让学生自己改表达式。
- 用 L1 报错讲“流程图是否连对”，用 L2 讲“表达式写对没”，用 L3 讲“运行时到底发生了什么”。
- 教育版会自动隐藏高级节点并限制执行时间，适合课堂演示。
- 代码预览面板可用于“图 → 代码”的对照教学，点击节点即可看到对应代码行。
- 建议让学生先画图、再读代码、最后自己写等价 Python。

## 项目结构

```text
backend/         编译器、执行器、错误映射、HTTP 服务
backend/web/     原生 SVG 画布（唯一真相源）
docs/            架构与报错契约文档
editors/vscode/  VS Code 语法高亮
examples/        示例 .snack
scripts/         维护与打包脚本
src-tauri/       Tauri 桌面外壳
tests/           验收与回归测试
```

## English Summary

CSGL (Casual Snack General-purpose Language) is a flowchart-first visual programming language for computational thinking education. The flowchart is the source of truth, expressions live inside nodes, and the backend validates the graph, builds an AST, generates deterministic Python with a source map, executes it in memory, and maps errors back to nodes. It ships as a native Tauri desktop app with a Python sidecar, in Standard, Education and Experimental editions.

## 贡献

欢迎提交 Issue 与 Pull Request。详见 [CONTRIBUTING.md](CONTRIBUTING.md)。请先运行全部测试，并保持：

- 流程图是唯一真相源；
- 不引入前端重型框架；
- 新增节点类型时同步修改 `ast_nodes`、`ast_builder`、`codegen`、`flow_validator` 与前端面板；
- 代码生成保持确定性。

## License

MIT。见 [LICENSE](LICENSE)。
