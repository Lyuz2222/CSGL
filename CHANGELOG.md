# Changelog

> 版本号与提交的精确对应以 Git tag 为准。仓库中没有完整的历史 tag 时，本文件按真实 `git log` 与当前未提交工作归纳，不凭空添加未发生的功能。

## [0.6.0] - 2026-12-31

### Added

- 经典 Dev-C++ 5.x 桌面 IDE 默认界面：文件/编辑/查看/运行/工具/设置/帮助菜单栏，图标 + 短文字工具栏，左侧可折叠节点库，`flow.snack / 画布` 标签，右侧属性面板，底部输出停靠与状态栏。
- 底部“输出 / 错误列表 / 调试与变量监视 / 生成代码预览”四标签停靠面板，支持拖动调整高度与折叠；错误列表点击定位节点，调试面板不遮挡画布，代码预览与节点/代码行高亮继续联动。
- 新增 `devcpp` 内置主题（经典 Windows 灰、3D 边框、白色网格画布、浅色节点与等宽语法高亮）；三版本默认主题统一为 `devcpp`，教育版仍可在外观市场选择 `classroom` 等高对比主题；用户手动选择的主题优先并持久化。
- Node 运行时 DOM stub 测试 `tests/theme_dom_stub.mjs` 与经典布局静态契约测试。

### Changed

- 外观市场由 15 套扩展为 16 套离线主题；其他主题的配色、自定义主题导入导出、搜索/收藏/预览能力全部保留。
- 版本号统一升级到 0.6.0（前端、后端、Tauri 配置、安装包清单、文档）。
- 底部停靠状态与侧栏折叠使用 CSS 变量/类控制，画布尺寸随停靠高度和折叠实时重算。

### Compatibility

- 不修改 AST、表达式解析、确定性 codegen、Source Map、四层报错契约、Gral 适配主流程与三版本权限校验。
- 教育版隐藏自定义函数与实验节点并 L1 拦截；标准版允许自定义函数不允许实验节点；实验版全部允许。

## [0.5.0] - 2026-12-23（Unreleased）

### Added

- 开源工程化：GitHub Actions CI、Issue/PR 模板、`CONTRIBUTING.md`、`CHANGELOG.md`。
- 自动保存草稿、启动恢复提示、最近文件列表（localStorage，按版本隔离）。
- 错误列表面板：聚合 L1-L4 与运行时错误，点击定位节点。
- 调试体验收尾：显示“执行到第 N 行前”、当前节点自动滚动到视野、停止时清理高亮与错误。
- 真实安装包回归检查清单 `docs/RELEASE_REGRESSION.md`。

### Changed

- 构建脚本改用 `python -m PyInstaller`，三版本产物显式复制到 `dist/*`。
- README、架构与报错契约文档更新。
- 版本号统一升级到 0.5.0。

## [0.4.0]

来源提交：`b9a1cae feat: UI/UX refactor, settings system and theme market`（2026-12-21）。

- IDE 式布局：顶部工具栏、可折叠节点库、属性/调试/文件标签页、状态栏。
- 声明式设置系统与持久化。
- 外观市场、多主题切换、主题 JSON 导入导出。
- 代码预览抽屉、节点与代码行高亮联动。
- 响应式侧栏与主题化 SVG/代码面板。

## [0.3.0] - 2026-12-20

来源提交：`0b60aa8 chore: bump version to 0.3.0`、`b3f5226 feat: fixed layout canvas, input nodes, undo/redo, custom functions, experimental nodes`（2026-12-18）。

- 固定排版画布、手动连线、正交折线与磁吸。
- 输入节点弹窗与输入重试链路。
- 撤销/重做。
- 自定义函数、实验性节点、多版本能力矩阵。
- 调试执行轨迹、单步与变量监视。
- `.txt` / `.gral` 导入导出与 Gral 保守适配。

## [0.2.x] - 2026-12-14

来源提交：`bf8292b chore: prepare CSGL open-source release`。

- 开源前工程整理、文档与打包准备。
- Tauri + Python Sidecar 桌面端、Token 鉴权与进程清理。
- Source Map、四层报错契约与验收测试。

## [0.1.0]

- CSGL 初始核心：流程图加载与 L1 校验、AST、Lark 表达式解析、确定性 Python 代码生成、`source_map`、L2-L4 错误映射、CLI 与原生 SVG 画布。
