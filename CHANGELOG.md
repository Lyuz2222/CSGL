# Changelog

> 版本号与提交的精确对应以 Git tag 为准。仓库中没有完整的历史 tag 时，本文件按真实 `git log` 与当前未提交工作归纳，不凭空添加未发生的功能。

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
