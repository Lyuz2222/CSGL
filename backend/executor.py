"""CSGL 生成代码的内存执行器。

使用 compile(code, "<csgl>", "exec") 后直接 exec()，不落盘、不写 .py 文件。
执行环境只暴露当前发行模式白名单内的内建函数；
edu / experimental 模式还会限制最长执行时间。
调试模式通过 sys.settrace 记录节点级执行轨迹与变量快照。
"""

from __future__ import annotations

import builtins
import math
import sys
import threading
import types
from dataclasses import dataclass
from types import CodeType, FrameType
from typing import Any, Callable, Mapping, Sequence

from backend import config
from backend.codegen import GeneratedCode

_OMIT = object()
_MAX_SNAPSHOT_VARS = 30
_MAX_SNAPSHOT_ITEMS = 20
_MAX_STRING = 200


class NeedInputSignal(Exception):
    """执行中需要前端补充输入。"""

    def __init__(
        self,
        prompt: str,
        *,
        node_id: str = "",
        line: int = 0,
        input_count: int = 0,
    ) -> None:
        self.prompt = prompt
        self.node_id = node_id
        self.line = line
        self.input_count = input_count
        super().__init__(f"需要输入：{prompt}")


def _make_input(
    input_values: Sequence[str],
    source_map: Mapping[int, str],
):
    """创建按顺序消费 input_values 的 input()，耗尽时抛出 NeedInputSignal。"""
    values = list(input_values)
    index = 0

    def _input(prompt: str = "") -> str:
        nonlocal index
        if index < len(values):
            value = values[index]
            index += 1
            return value
        frame = sys._getframe(1)
        line = frame.f_lineno
        raise NeedInputSignal(
            str(prompt),
            node_id=source_map.get(line, ""),
            line=line,
            input_count=index,
        )

    return _input


@dataclass(frozen=True)
class ExecutionResult:
    """执行结果：执行后的全局命名空间、source_map 与可选调试轨迹。"""

    globals: Mapping[str, Any]
    source_map: Mapping[int, str]
    trace: tuple[dict[str, Any], ...] = ()
    trace_warning: str | None = None


def build_globals(
    input_values: Sequence[str] = (),
    source_map: Mapping[int, str] | None = None,
) -> dict[str, Any]:
    """构造当前模式白名单内的执行环境，并注入受控 input。"""
    safe = {
        name: getattr(builtins, name) for name in config.safe_builtin_names()
    }
    safe["input"] = _make_input(input_values, source_map or {})
    # exec 在缺少 __builtins__ 时会自动注入完整内建模块；显式置空才能真正落实白名单。
    return {"__builtins__": {}, **safe}


def _json_value(value: Any, depth: int = 0) -> Any:
    """把变量转成有界的 JSON 值；不支持的类型返回 _OMIT。"""
    if value is None or isinstance(value, (bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else str(value)
    if isinstance(value, str):
        return value if len(value) <= _MAX_STRING else value[:_MAX_STRING] + "…"
    if depth >= 3:
        return "…"
    if isinstance(value, (list, tuple)):
        return [
            converted
            for item in list(value)[:_MAX_SNAPSHOT_ITEMS]
            if (converted := _json_value(item, depth + 1)) is not _OMIT
        ]
    if isinstance(value, dict):
        result: dict[str, Any] = {}
        for key, item in list(value.items())[:_MAX_SNAPSHOT_ITEMS]:
            converted = _json_value(item, depth + 1)
            if converted is _OMIT:
                continue
            result[key if isinstance(key, str) else repr(key)] = converted
        return result
    return _OMIT


def _snapshot_vars(frame: FrameType) -> dict[str, Any]:
    """抓取当前帧的用户变量快照，key 按字典序。"""
    merged = dict(frame.f_globals)
    merged.update(frame.f_locals)
    result: dict[str, Any] = {}
    for name in sorted(merged):
        if name.startswith("__") or name == "input":
            continue
        if len(result) >= _MAX_SNAPSHOT_VARS:
            break
        value = merged[name]
        if callable(value) or isinstance(value, types.ModuleType):
            continue
        converted = _json_value(value)
        if converted is not _OMIT:
            result[name] = converted
    return result


def _exec_with_timeout(
    compiled: CodeType,
    environment: dict[str, Any],
    timeout: float | None,
    collector: Callable[[FrameType], None] | None = None,
) -> None:
    """在超时限制内执行代码；可选记录调试轨迹；超时抛出 TimeoutError。"""
    if timeout is None and collector is None:
        exec(compiled, environment)
        return

    timed_out = threading.Event()
    timer = None
    if timeout is not None:
        timer = threading.Timer(timeout, timed_out.set)
        timer.daemon = True
        timer.start()

    errors: list[BaseException] = []

    def trace(frame: FrameType, event: str, arg: object) -> object:
        if (
            event == "line"
            and collector is not None
            and frame.f_code.co_filename == "<csgl>"
        ):
            collector(frame)
        if timeout is not None and timed_out.is_set():
            raise TimeoutError(f"执行超时（超过 {timeout:g} 秒）")
        return trace

    def target() -> None:
        try:
            sys.settrace(trace)
            exec(compiled, environment)
        except BaseException as exc:  # noqa: BLE001 - 传回主线程
            errors.append(exc)
        finally:
            sys.settrace(None)

    worker = threading.Thread(target=target, daemon=True)
    worker.start()
    if timeout is None:
        worker.join()
    else:
        worker.join(timeout)
        if timer is not None:
            timer.cancel()
        if worker.is_alive():
            # 给 trace 一个在下一行抛出并结束线程的机会。
            worker.join(0.5)
            raise TimeoutError(f"执行超时（超过 {timeout:g} 秒）")

    if errors:
        raise errors[0]


def execute(
    code: str,
    source_map: Mapping[int, str],
    *,
    filename: str = "<csgl>",
    input_values: Sequence[str] = (),
    debug: bool = False,
    max_steps: int | None = None,
    trace_sink: list[dict[str, Any]] | None = None,
    warning_sink: list[str] | None = None,
) -> ExecutionResult:
    """在内存中编译并执行代码，返回命名空间、source_map 与可选调试轨迹。"""
    compiled = compile(code, filename, "exec")
    environment = build_globals(input_values, source_map)
    trace_steps: list[dict[str, Any]] = trace_sink if trace_sink is not None else []
    warnings: list[str] = warning_sink if warning_sink is not None else []

    collector: Callable[[FrameType], None] | None = None
    if debug:
        limit = (
            max_steps if max_steps is not None else config.debug_max_steps()
        )
        limit = max(0, int(limit))

        def collector(frame: FrameType) -> None:
            if len(trace_steps) >= limit:
                if not warnings:
                    warnings.append(f"执行轨迹超过 {limit} 步，已停止记录")
                return
            node_id = source_map.get(frame.f_lineno)
            if not node_id:
                return
            snapshot = _snapshot_vars(frame)
            if trace_steps and trace_steps[-1]["node_id"] == node_id:
                trace_steps[-1]["python_line"] = frame.f_lineno
                trace_steps[-1]["vars"] = snapshot
                return
            trace_steps.append(
                {
                    "seq": len(trace_steps) + 1,
                    "node_id": node_id,
                    "python_line": frame.f_lineno,
                    "vars": snapshot,
                }
            )

    _exec_with_timeout(
        compiled,
        environment,
        config.execution_timeout(),
        collector,
    )
    return ExecutionResult(
        globals=environment,
        source_map=dict(source_map),
        trace=tuple(trace_steps),
        trace_warning=warnings[0] if warnings else None,
    )


def execute_generated(
    generated: GeneratedCode,
    *,
    input_values: Sequence[str] = (),
    debug: bool = False,
    max_steps: int | None = None,
    trace_sink: list[dict[str, Any]] | None = None,
    warning_sink: list[str] | None = None,
) -> ExecutionResult:
    """执行 codegen 的输出。"""
    return execute(
        generated.code,
        generated.source_map,
        input_values=input_values,
        debug=debug,
        max_steps=max_steps,
        trace_sink=trace_sink,
        warning_sink=warning_sink,
    )
