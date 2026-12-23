## 变更说明

<!-- 这个 PR 做了什么？为什么？ -->

## 类型

- [ ] Bug 修复
- [ ] 新功能 / 节点
- [ ] 文档
- [ ] 工程化 / 构建
- [ ] 重构（不改变行为）

## 检查清单

- [ ] `node --check backend/web/app.js`
- [ ] `python -m tests.test_acceptance`
- [ ] `python -m tests.test_input_flow`
- [ ] `python -m tests.test_functions_and_experimental`
- [ ] `python -m tests.test_gral_adapter`
- [ ] `python -m tests.test_frontend_contract`
- [ ] 未提交 `dist/`、`src-tauri/target/`、`*.exe`、`*.pdb`、`*.obj`、`node_modules/`
- [ ] 若新增节点：已同步 `ast_nodes`、`ast_builder`、`codegen`、`flow_validator`、前端注册与测试
- [ ] 若新增设置：已使用 `registerSetting` 并补测试

## 关联 Issue

Closes #
