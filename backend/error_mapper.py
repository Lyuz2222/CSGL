"""L3 运行时异常映射：traceback 行号 -> source_map -> 节点级中文报错。

executor 保持纯粹的编译/执行职责；本模块负责捕获异常、定位 <csgl> frame、
查询 source_map，并把 Python 原生异常翻译成中文。
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Mapping, Sequence

from backend.codegen import GeneratedCode
from backend.executor import ExecutionResult, NeedInputSignal, execute

_CSGL_FILENAME = "<csgl>"
_UNSUPPORTED_OPERAND = re.compile(
    r"unsupported operand type\(s\) for (.+?): '(.+?)' and '(.+?)'"
)


@dataclass(frozen=True)
class RuntimeIssue:
    """一条 L3 运行时错误。"""

    node_id: str
    line: int
    exception_type: str
    reason: str
    message: str

    def as_dict(self) -> dict[str, Any]:
        """返回可 JSON 序列化的错误字典。"""
        return {
            "node_id": self.node_id,
            "line": self.line,
            "exception_type": self.exception_type,
            "reason": self.reason,
            "message": self.message,
        }


class CSGLRuntimeError(RuntimeError):
    """携带节点级中文信息的运行时错误。"""

    def __init__(self, issue: RuntimeIssue) -> None:
        self.issue = issue
        super().__init__(issue.message)


class CSGLInternalError(RuntimeError):
    """表示 CSGL 自身的内部错误（L4）。"""


def find_csgl_frame(exc: BaseException) -> int | None:
    """返回 traceback 中最后一个 <csgl> frame 的行号。"""
    last_line: int | None = None
    tb = exc.__traceback__
    while tb is not None:
        if tb.tb_frame.f_code.co_filename == _CSGL_FILENAME:
            last_line = tb.tb_lineno
        tb = tb.tb_next
    return last_line


def translate_exception(exc: BaseException) -> str:
    """把常见 Python 异常翻译成中文原因。"""
    if isinstance(exc, NameError):
        name = getattr(exc, "name", None)
        return f"变量未定义：{name}" if name else "变量未定义"
    if isinstance(exc, ZeroDivisionError):
        return "除零错误（除数不能为 0）"
    if isinstance(exc, TypeError):
        return _translate_type_error(exc)
    if isinstance(exc, TimeoutError):
        return str(exc) or "执行超时"
    if isinstance(exc, KeyError):
        return f"键不存在：{exc}"
    if isinstance(exc, IndexError):
        return f"下标越界：{exc}"
    if isinstance(exc, ValueError):
        return f"值不合法：{exc}"
    if isinstance(exc, RuntimeError):
        return str(exc)
    if isinstance(exc, AssertionError):
        return f"断言失败：{exc}" if str(exc) else "断言失败"
    return f"{type(exc).__name__}：{exc}"


def map_exception(
    exc: BaseException, source_map: Mapping[int, str]
) -> RuntimeIssue:
    """把异常映射为节点级中文错误；无法定位时视为内部错误。"""
    line = find_csgl_frame(exc)
    if line is None:
        raise CSGLInternalError(
            f"异常没有 <csgl> 调用帧：{type(exc).__name__}：{exc}"
        )
    node_id = source_map.get(line)
    if node_id is None:
        raise CSGLInternalError(
            f"source_map 缺少生成第 {line} 行的记录：{type(exc).__name__}：{exc}"
        )
    reason = translate_exception(exc)
    message = f"节点 {node_id}（生成第 {line} 行）出错：{reason}"
    return RuntimeIssue(
        node_id=node_id,
        line=line,
        exception_type=type(exc).__name__,
        reason=reason,
        message=message,
    )


def run_generated(
    generated: GeneratedCode,
    *,
    input_values: Sequence[str] = (),
    debug: bool = False,
    max_steps: int | None = None,
    trace_sink: list[dict[str, Any]] | None = None,
    warning_sink: list[str] | None = None,
) -> ExecutionResult:
    """执行 codegen 输出，并把运行时异常映射为节点级中文错误。"""
    try:
        return execute(
            generated.code,
            generated.source_map,
            input_values=input_values,
            debug=debug,
            max_steps=max_steps,
            trace_sink=trace_sink,
            warning_sink=warning_sink,
        )
    except NeedInputSignal:
        raise
    except Exception as exc:
        if isinstance(exc, CSGLRuntimeError):
            raise
        issue = map_exception(exc, generated.source_map)
        raise CSGLRuntimeError(issue) from exc


def _translate_type_error(exc: TypeError) -> str:
    """把 TypeError 翻译成中文，尽量保留运算与类型信息。"""
    match = _UNSUPPORTED_OPERAND.search(str(exc))
    if match:
        operator, left, right = match.groups()
        return f"类型不匹配：{left} 与 {right} 不支持 {operator} 运算"
    return f"类型不匹配：{exc}"
