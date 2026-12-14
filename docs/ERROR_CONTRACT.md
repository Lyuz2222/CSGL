# CSGL 四层报错契约

CSGL 的目标不是“不报错”，而是**把错误定位到用户能看懂的位置**：节点、表达式行列或生成代码行。

## 总览

| 层级 | 名称 | 负责模块 | 典型原因 | 是否用户错误 |
|---|---|---|---|---|
| L1 | 流程校验 | `flow_validator.py` | 无开始节点、分支缺失、循环体逃逸、必填字段缺失、模式不允许的节点 | 是 |
| L2 | 表达式语法 | `expr_parser.py` | 括号不匹配、非法 token、未知运算符 | 是 |
| L3 | 运行时错误 | `error_mapper.py` | 变量未定义、除零、类型不匹配、下标越界、执行超时 | 是 |
| L4 | 内部错误 | `error_mapper.py` / CLI | codegen 不支持节点、source_map 缺行、CSGL 自身缺陷 | 否 |

## L1：流程校验

`validate_flow(flow)` 永远返回列表，不抛出裸异常：

```python
@dataclass(frozen=True)
class ValidationIssue:
    node_id: str
    code: str
    message: str
```

覆盖规则：

- 无 `start` / 多个 `start`；
- 重复节点 id；
- 未知节点类型；
- 必填字段缺失或为空；
- 指向不存在节点的边；
- 非 `end` 节点没有出边（`DEAD_END`）；
- `if` 缺少 `true`/`false` 或存在非法分支；
- `loop` 缺少 `body`/`exit`、body 无回边、循环体逃逸；
- 从 `start` 不可达的节点；
- `math` 节点的 `op` 不在 `+ - * / %` 中；
- 教育版出现 `call` / `network` / `file` 等高级节点（`MODE_UNSUPPORTED_NODE`）。

示例：

```text
[MISSING_FIELD] 节点“n1”是 input 节点，但缺少非空字符串字段 prompt
[MODE_UNSUPPORTED_NODE] 教育版不支持该高级节点：call
[IF_MISSING_BRANCH] if 节点“n3”必须恰有一条 label 为 false 的出边
```

## L2：表达式语法

`expr_parser` 捕获 Lark 的 `UnexpectedInput`，产出：

```python
@dataclass(frozen=True)
class ExpressionIssue:
    node_id: str
    expr_line: int
    column: int
    message: str
```

定位依据是节点内的 `expr_lines` 与表达式原文。示例：

```text
节点 n2 的表达式第 1 行第 8 列：意外的输入“)”
```

## L3：Python 运行时错误

执行器只暴露白名单内建函数。运行时异常由 `error_mapper` 捕获：

1. 从 traceback 找到最后一个文件名为 `<csgl>` 的帧，取 `tb_lineno`；
2. 用 `source_map[tb_lineno]` 得到 `node_id`；
3. 翻译异常原因。

输出：

```python
RuntimeIssue(
    node_id="n2",
    line=5,
    exception_type="ZeroDivisionError",
    reason="除零错误（除数不能为 0）",
    message="节点 n2（生成第 5 行）出错：除零错误（除数不能为 0）",
)
```

已覆盖：`NameError`、`ZeroDivisionError`、`TypeError`、`KeyError`、`IndexError`、`ValueError`、`TimeoutError`、`RuntimeError`。

执行超时（教育版 3 秒 / 实验版 10 秒）同样属于 L3：

```text
节点 n4（生成第 9 行）出错：执行超时（超过 3 秒）
```

## L4：内部错误

当异常无法定位到 `<csgl>` 帧，或 `source_map` 缺少对应行时：

```text
[CSGL 内部错误] source_map 缺少生成第 7 行的记录：KeyError：...
```

L4 的原则是**不伪装成用户错误**，保留异常类型与生成代码上下文，便于开发者修复。

## 不变量

1. 每个 AST 节点携带 `node_id`。
2. `codegen` 的每一行都经过 `emit(line, node_id)`。
3. `len(source_map) == len(generated_lines)`。
4. `validate_flow` 不抛异常。
5. 错误信息使用中文；L2/L3 尽量包含节点与行列/生成行号。
6. 教育版与实验版的差异只影响允许的节点、内建函数与超时，不改变错误层级契约。

## 测试覆盖

- `tests/test_week4.py`：L2 定位、L3 映射、循环体逃逸。
- `tests/test_week5.py`：HTTP 静态资源与 `/api/run` 节点错误。
- `tests/test_teaching_nodes.py`：新节点 codegen、L1 必填字段、codegen 响应字段。
- `tests/test_modes.py`：教育版节点拦截、沙盒与超时。
- `tests/test_acceptance.py`：A1-A6 端到端验收。
