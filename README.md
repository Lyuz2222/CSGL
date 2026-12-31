# CSGL / 休闲小零食通用语言

**面向计算思维培养的流程式可视化编程语言：流程图是唯一真相源，编译为 Python 执行。**

[![Release](https://img.shields.io/github/v/release/Lyuz2222/CSGL)](https://github.com/Lyuz2222/CSGL/releases/latest)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-Windows%2010%2F11%20x64-0078D6)](#安装与快速开始)

**[⬇️ 下载最新版](https://github.com/Lyuz2222/CSGL/releases/latest)**

![CSGL 演示](docs/images/demo.gif)

![代码高亮](docs/images/code-preview.png)

> 截图/GIF 占位说明：请把演示 GIF 放到 `docs/images/demo.gif`，把代码预览截图放到 `docs/images/code-preview.png`。仓库不提交临时乱码文件名或未脱敏截图。

[架构说明](docs/ARCHITECTURE.md) · [报错契约](docs/ERROR_CONTRACT.md) · [安装包回归清单](docs/RELEASE_REGRESSION.md) · [贡献指南](CONTRIBUTING.md) · [变更日志](CHANGELOG.md)

---

## 为什么做 CSGL

- **Scratch 偏“玩具化”**：拖积木直观，但离真实的文本代码、变量与语法还有距离。
- **直接写 Python 对初学者挫败**：一个缩进、括号或引号错误就会让程序完全跑不起来。
- **CSGL 的折中**：保留流程图的直观控制流，但表达式必须手写（`score >= 60`、`i + 1`、`len("abc")`），后端真实编译为 Python 并执行。
- **报错精准到节点**：不是一行模糊的 `Traceback`，而是“节点 n2（生成第 5 行）出错：除零错误（除数不能为 0）”。
- **生成的 Python 可见**：代码预览面板把“图”与“代码”对照起来，帮助学习者完成从流程图到文本代码的过渡。

---

## 核心特性

- **固定排版画布**：点击节点类型 → 点击画布放置；节点位置固定，避免误拖。
- **经典 Dev-C++ 5.x 界面**：顶部菜单栏与工具栏、左侧可折叠节点库、白色网格画布、右侧属性面板、底部停靠面板（输出 / 错误列表 / 调试与变量监视 / 生成代码预览）及状态栏；底部面板可拖动调整高度与折叠。
- **手动连线**：从节点上/下/左/右四边引出，自动生成**正交折线**；支持磁吸吸附与吸附距离设置。
- **删除节点 / 连线**：支持选中后键盘 `Delete`、按钮删除，以及边上的宽命中区点击。
- **四层报错契约（L1–L4）+ Source Map**：每个 AST 节点携带 `node_id`，生成代码的每一行都记录来源节点。
- **代码预览与高亮联动**：底部非模态停靠页与代码抽屉展示生成的 Python，点击画布节点高亮对应代码行（含行号）。
- **调试运行**：单步、上一步、播放/暂停、停止；执行轨迹与变量监视表；当前节点独立高亮。
- **输入节点交互**：执行到 `input` 节点时弹出输入框，后端按顺序注入，不阻塞 stdin。
- **撤销 / 重做**：`Ctrl+Z`、`Ctrl+Y` / `Ctrl+Shift+Z` 与界面按钮，覆盖放置、删除、连线、属性修改、导入清空等操作。
- **自定义函数**（Standard / Experimental）：`func_def`、`return`、`call_func`，支持递归。
- **实验版节点**（仅 Experimental）：`for_range`、`break`/`continue`、列表/字典操作、高级运算、字符串操作、类型转换、断言等 17 种。
- **设置系统**：声明式 Schema 自动渲染，支持搜索、级别筛选、恢复默认、设置 JSON 导入/导出。
- **外观市场**：内置 16 套离线主题，支持搜索、分类、收藏、预览、一键应用、主题 JSON 导入/导出。
- **TXT / .gral 导入导出**：`.txt` 与 `.snack` 同格式；`.gral` 仅支持有限子集（见下文）。
- **三版本隔离**：同一套源码通过 `CSGL_MODE` 与 Tauri 配置覆盖生成 Standard / Education / Experimental，安装包可共存。
- **极简依赖**：Python 3.10+，仅标准库 + [Lark](https://github.com/lark-parser/lark)；前端为原生 HTML/CSS/JS + SVG，无 React/Vue。

---

## 三个版本对比

| 维度 | Standard 标准版 | Education 教育版 | Experimental 实验版 |
|---|---|---|---|
| 适用人群 | 开发者 / 通用 | 中小学课堂 | 尝鲜 / 验证 |
| `CSGL_MODE` | `standard` | `edu` | `experimental` |
| 基础节点 | ✅ | ✅ | ✅ |
| 自定义函数（`func_def`/`return`/`call_func`） | ✅ | ❌ 隐藏并在 L1 拦截 | ✅ |
| 实验性节点（17 种） | ❌ 隐藏并在 L1 拦截 | ❌ 隐藏并在 L1 拦截 | ✅ |
| 执行沙盒 | 白名单内建函数 | 严格白名单 + 节点白名单 | 白名单 + 更多内建函数 |
| 执行超时 | 不额外限制 | **3 秒** | **10 秒** |
| 调试最大步数 | 2000 | 500 | 5000 |
| 默认主题 | `devcpp` | `devcpp` | `devcpp` |
| 徽章 | 💻 标准版 | 🎓 教育版 | 🧪 实验版 (可能不稳定) |
| 稳定性 | 较高 | 高（教学用） | 可能有 Bug |

模式通过构建期 `CSGL_MODE` 固化进 Rust 二进制（`option_env!`），再由 Rust 传给 Python Sidecar 与前端，不依赖用户机器上的环境变量。

---

## 架构

```mermaid
flowchart TD
    UI["前端画布 backend/web (SVG + 原生 JS)"]
    TAURI["Tauri v2 / Rust (src-tauri)"]
    SIDE["Python Sidecar (backend/sidecar_main.py)"]
    LOADER["flow_loader"]
    VALIDATOR["flow_validator / L1"]
    BUILDER["ast_builder + expr_parser / L2"]
    CODEGEN["codegen + source_map"]
    EXEC["executor (沙盒 / 超时 / trace)"]
    MAPPER["error_mapper / L3-L4"]
    HIGHLIGHT["前端节点高亮 / 变量面板 / 错误列表"]

    UI -->|"/api/run /api/execute /api/codegen /api/gral/*"| TAURI
    TAURI -->|"HTTP 127.0.0.1 + X-CSGL-Token"| SIDE
    SIDE --> LOADER --> VALIDATOR --> BUILDER --> CODEGEN
    CODEGEN --> EXEC --> MAPPER
    MAPPER -->|"JSON 结果"| UI
    CODEGEN -->|"code + source_map"| UI
    UI --> HIGHLIGHT
```

桌面端补充：Rust 启动 `csgl-server.exe` Sidecar，读取 stdout 中的 `CSGL_SIDECAR_PORT=<port>`，生成一次性 UUID Token 通过 `CSGL_AUTH_TOKEN` 传入；窗口关闭或应用退出时结束整个 Sidecar 进程树。Web 开发模式可用 `snack serve`。

更完整的目录、数据流、`.snack` schema、Source Map 与多版本配置说明见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，报错契约见 [docs/ERROR_CONTRACT.md](docs/ERROR_CONTRACT.md)。

---

## 安装与快速开始

### 从 GitHub Releases 下载

前往 **[最新版 Releases](https://github.com/Lyuz2222/CSGL/releases/latest)**，下载对应版本：

| 安装包 | 版本 |
|---|---|
| `CSGL_0.6.0_x64-setup.exe` | Standard 标准版 |
| `CSGL Education_0.6.0_x64-setup.exe` | Education 教育版 |
| `CSGL Experimental_0.6.0_x64-setup.exe` | Experimental 实验版 |

- **系统要求**：仅支持 **Windows 10 / 11 x64**（Tauri v2 + WebView2 + Win64 Sidecar）。
- **未签名提示**：当前安装包未做代码签名。若 Windows SmartScreen 提示“Windows 已保护你的电脑”，可点击“更多信息” → “仍要运行”。请只从本仓库 Releases 下载。

启动后：从左侧节点库点击类型，再点击画布放置；从节点边框拖出连线到目标节点（靠近时磁吸高亮）；点击“运行”或“调试运行”。

### 示例流程

仓库 `examples/` 自带：

- `hello.snack`：打印 `你好，CSGL！`
- `grade.snack`：成绩判断（输出 `及格`）
- `loop.snack`：倒计时循环
- `calc.snack`：分支 + 循环

```bash
snack run examples/hello.snack
# 你好，CSGL！

snack run examples/grade.snack
# 及格

snack run examples/calc.snack --show-code
# 打印生成的 Python 与 source_map
```

`snack` 不在 PATH 时可用 `python -m backend ...`。

### 源码构建

要求：Python 3.10+、Node.js、Rust（`x86_64-pc-windows-msvc`）、MSVC Build Tools、WebView2。

```powershell
# Python 开发模式
python -m venv .venv
.venv\Scripts\activate
python -m pip install -e .
python -m pip install lark

# 纯 Web 画布
snack serve

# 桌面端开发
npm install
npx tauri dev
```

### 打包桌面端

1. 打包 Sidecar（必须带 `--collect-all lark`）：

```powershell
python -m PyInstaller --noconfirm --clean --onefile `
  --name csgl-server-x86_64-pc-windows-msvc `
  --paths . --collect-all lark `
  --add-data "backend/grammar.lark;backend" `
  --distpath src-tauri/binaries backend/sidecar_main.py
```

2. 三版本一起打包（先清空 `bundle\nsis`，再精确复制到 `dist\standard`、`dist\edu`、`dist\experimental`）：

```powershell
./scripts/build-releases.ps1
```

或者单版本示例：

```powershell
$env:CSGL_MODE="edu"
python -m PyInstaller --noconfirm --clean --onefile `
  --name csgl-server-x86_64-pc-windows-msvc `
  --paths . --collect-all lark `
  --add-data "backend/grammar.lark;backend" `
  --distpath src-tauri/binaries backend/sidecar_main.py
cargo clean -p csgl-desktop --manifest-path src-tauri/Cargo.toml
npx tauri build --config src-tauri/tauri.edu.conf.json --bundles nsis
Remove-Item Env:CSGL_MODE
```

预期产物：

```text
dist/standard/CSGL_0.6.0_x64-setup.exe
dist/edu/CSGL Education_0.6.0_x64-setup.exe
dist/experimental/CSGL Experimental_0.6.0_x64-setup.exe
```

### 运行测试

```powershell
node --check backend/web/app.js
python -m tests.test_acceptance
python -m tests.test_input_flow
python -m tests.test_functions_and_experimental
python -m tests.test_gral_adapter
python -m tests.test_frontend_contract
node tests/theme_dom_stub.mjs
```

或一条命令：

```powershell
./scripts/run-tests.ps1
```

---

## 设置与外观市场

- **设置面板**（顶部工具栏“⚙ 设置”）：
  - 由声明式 Schema 自动渲染，按“通用 / 外观 / 画布 / 运行与调试 / 代码预览 / 文件与兼容 / 安全与版本”分组。
  - 支持搜索、基础/高级/实验级别筛选、恢复默认、设置 JSON 导入/导出。
  - 持久化在 `localStorage`（`csgl-settings`，带版本号，旧数据自动迁移合并默认值）。
  - 受版本限制的开关会显示“受当前版本限制”并禁用，**不会绕过**后端权限校验。
- **外观市场**：
  - 内置 16 套离线主题：Dev-C++ 经典（`devcpp`）、Candy、Classroom、Dark Geek、High Contrast、Solarized、Nord、Dracula、Catppuccin、Tokyo Night、Monokai、Paper、Neon、Sakura、Ocean、Matrix。
  - 卡片带纯 CSS 预览（节点 + 连线 + 代码高亮），支持搜索、分类、收藏、一键应用、当前使用标记。
  - 支持“导入主题 JSON”“导出当前主题”；自定义主题保存在本地 `localStorage`。
  - **完全离线**：不联网下载主题，不加载远程脚本，不放宽 CSP。
- 主题通过 `<html data-theme="...">` 与 CSS 变量生效，覆盖节点、连线、选中/错误/调试高亮、代码面板与面板背景。
- 三版本默认主题均为 `devcpp`（标准版重点；教育版仍保留高对比选项）；用户手动应用的主题保存在 `csgl-theme`，重启后优先于版本默认值。

---

## 调试与报错

### 四层报错契约

| 层级 | 负责模块 | 内容 | 示例 |
|---|---|---|---|
| L1 | `flow_validator` | 流程结构 | 无开始节点、缺少分支、循环体逃逸、必填字段缺失、版本不允许的节点 |
| L2 | `expr_parser` | 表达式语法 | 括号不匹配、非法 token，带节点与列号 |
| L3 | `error_mapper` | Python 运行时 | 变量未定义、除零、类型错误、下标越界、执行超时、断言失败 |
| L4 | `error_mapper` / CLI | CSGL 内部错误 | 不伪装成用户错误，保留生成代码上下文 |

错误信息统一为中文，尽量包含 `node_id` 与生成代码行号。详见 [docs/ERROR_CONTRACT.md](docs/ERROR_CONTRACT.md)。

### 调试运行

- 点击“调试运行”后，后端通过 `sys.settrace` 记录节点级执行轨迹（`trace`）、变量快照与对应 Python 行号。
- 支持上一步 / 下一步 / 播放 / 暂停 / 停止，显示当前步数、节点类型与“执行到 Python 第 N 行前”。
- 变量监视表按变量名字典序展示当前值；当前调试节点使用独立高亮样式。
- 代码预览面板打开时，随调试步骤高亮对应代码行。
- 输入节点在调试中同样弹出输入框，收集后带 `input_values` 重新执行并重新生成轨迹。
- 最大轨迹步数受版本上限限制（教育版 500 / 标准版 2000 / 实验版 5000）。

### 错误列表面板

底部停靠面板的“错误列表”标签页聚合 L1–L4、网络与调试错误：节点 ID、错误码、中文说明；点击错误项会选中并高亮对应节点；支持清空；运行/调试重新开始时清空；停止调试时清理旧错误。

### 节点类型速查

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

实验节点（仅 `experimental`）：`for_range`、`break_node`、`continue_node`、`list_create`、`list_set`、`list_len`、`list_pop`、`list_sort`、`list_slice`、`dict_create`、`dict_set`、`dict_get`、`dict_has`、`math_advanced`、`string_op`、`type_convert`、`assert_node`。

---

## Gral 联动（有限子集）

Gral 是一个基于有向图的低级语言，由 `Graly.exe`（C++）编译，并依赖 `nasm` 与 `gcc`，目标为 Win64 COFF，仅支持 Windows x64。

CSGL 当前只实现了**有限且保守**的适配：

- **CSGL → Gral 导出**：仅支持可无损映射的子集：
  - `start`（无 `stmt`，只有 `next`）
  - `end` → `stmt(id, "end()")`
  - `assign` → `stmt(id, "x = expr")`（仅 INT 表达式）
  - `print` → `stmt(id, "out_int(expr)")`（仅 INT）
  - `input` → `stmt(id, "in_int(x)")`（仅 int；prompt 丢弃并给 warning）
  - `if` → 无 `stmt`，只生成 `next(id, cond ? trueId : falseId)`，条件必须为 BOOL
- **变量**：只收集全局 INT 变量并生成 `var x = 0`；Gral 运行时只有 INT / BOOL，字符串不支持。
- **暂不支持**：`loop`、字符串 `print`、`out_char`、自定义函数/递归、列表/字典/实验节点，以及任何非法标识符、一元负号、超过 INT32_MAX 的字面量。遇到不支持的节点会返回结构化错误并列出 `unsupported_nodes`，不会生成错误代码。
- **Gral → CSGL 导入**：只支持本适配器生成的 `// CSGL-GRAL v1` 往返格式；真实 Graly 完整源码会返回：
  `暂不支持直接导入完整 Graly 源码，请使用 CSGL 导出的 .gral 往返`
- **中文路径**：当前 `Graly.exe` 对中文路径不可用，请使用 ASCII 临时路径。
- **不随仓库分发**：`Graly.exe` 与编译产物不提交；若把 `Graly.exe` 放到 `integrations/gral/bin/Graly.exe`，可选集成测试会运行，否则跳过（SKIP）。

因此，请不要把它理解为“已与 Graly 完整互通”；目前只是可验证的有限子集与往返格式支持。

---

## 安全说明

- **教育版沙盒**：执行环境只暴露白名单内建函数，不提供 `open`、`__import__` 等能力；`edu` 模式还会拦截自定义函数与实验节点。
- **执行超时**：教育版 3 秒、实验版 10 秒，超时作为 L3 错误返回。
- **Token 鉴权**：桌面端 Rust 每次启动生成随机 UUID Token，通过 `CSGL_AUTH_TOKEN` 传给 Sidecar；前端请求需带 `X-CSGL-Token`。Token 不写入磁盘或 `.snack`。
- **仅本机监听**：Sidecar 只监听 `127.0.0.1`。
- **不要运行来源不明的 `.snack`**：Python `exec` 不是严格的安全沙箱，Standard / Experimental 尤其如此。
- **不提供公网任意执行**：CSGL 没有在线执行后端，也不会开放公网执行接口。
- `.gral` 导出/导入完全在本机完成，不上传任何数据。

---

## 面向信息课教师

- 先用 `hello` / `grade` 示例讲“顺序、分支、循环”，再让学生改表达式。
- 用 L1 报错讲“流程图是否连对”，用 L2 讲“表达式写对没”，用 L3 讲“运行时到底发生了什么”。
- 教育版默认与标准版统一的 `devcpp` 主题（可在外观市场改用 `classroom` 等高对比主题）、隐藏高级节点并限制执行时间，适合课堂投影与演示。
- 代码预览 + 调试运行可做“图 → 代码 → 执行轨迹”的对照教学。
- 建议让学生先画图、再读代码、最后自己写等价 Python。

---

## English Summary

CSGL (Casual Snack General-purpose Language) is a flowchart-first visual programming language for computational thinking education. The flowchart is the single source of truth, expressions are written inside nodes, and the backend validates the graph, builds an AST, generates deterministic Python with a source map, executes it in memory, and maps errors back to nodes. It is built with a native HTML/CSS/JS + SVG canvas, Python 3.10+ (standard library + Lark), and Tauri v2 with a PyInstaller-packaged Python sidecar. Three editions are built from one codebase: Standard (full basics + custom functions), Education (sandboxed, timeout-limited, node whitelist, no custom functions or experimental nodes) and Experimental (all experimental nodes and features, possibly unstable). All editions default to the classic Dev-C++-style desktop layout and `devcpp` theme, while keeping the theme market and user theme choice persistent.

---

## 项目结构

```text
backend/          编译器、执行器、错误映射、HTTP 服务、Sidecar
backend/web/      原生 SVG 画布（唯一前端真相源）
docs/               架构、报错契约、安装包回归清单
editors/vscode/   VS Code 语法高亮
examples/          示例 .snack
scripts/            测试与三版本打包脚本
src-tauri/        Tauri v2 桌面外壳与三版配置
tests/              验收与回归测试
```

---

## 贡献与反馈

- 欢迎提交 Issue 与 Pull Request，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 反馈 Bug 请使用仓库的 Issue 模板，并附上版本号、系统、复现步骤和最小 `.snack`。
- 如果 CSGL 对你有帮助，欢迎 Star 或提 Issue。
- 开发约定：流程图是唯一真相源；不引入前端重型框架；新增节点需同步修改 `ast_nodes`、`ast_builder`、`codegen`、`flow_validator` 与前端面板；代码生成必须保持确定性。

## License

MIT。见 [LICENSE](LICENSE)。
