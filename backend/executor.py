"""CSGL 生成代码的内存执行器。

使用 compile(code, "<csgl>", "exec") 后直接 exec()，不落盘、不写 .py 文件。
执行环境只暴露当前发行模式白名单内的内建函数；
edu / experimental 模式还会限制最长执行时间。
"""

from __future__ import annotations

import builtins
import sys
import threading
from dataclasses import dataclass
from types import CodeType
from typing import Any, Mapping, Sequence

from backend import config
from backend.codegen import GeneratedCode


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
    """执行结果：执行后的全局命名空间与 source_map。"""

    globals: Mapping[str, Any]
    source_map: Mapping[int, str]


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


def _exec_with_timeout(
    compiled: CodeType,
    environment: dict[str, Any],
    timeout: float | None,
) -> None:
    """在超时限制内执行代码；超时抛出 TimeoutError。"""
    if timeout is None:
        exec(compiled, environment)
        return

    timed_out = threading.Event()
    timer = threading.Timer(timeout, timed_out.set)
    timer.daemon = True
    timer.start()
    errors: list[BaseException] = []

    def trace(frame: object, event: str, arg: object) -> object:
        if timed_out.is_set():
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
    worker.join(timeout)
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
) -> ExecutionResult:
    """在内存中编译并执行代码，返回命名空间与 source_map。"""
    compiled = compile(code, filename, "exec")
    environment = build_globals(input_values, source_map)
    _exec_with_timeout(compiled, environment, config.execution_timeout())
    return ExecutionResult(globals=environment, source_map=dict(source_map))


def execute_generated(
    generated: GeneratedCode,
    *,
    input_values: Sequence[str] = (),
) -> ExecutionResult:
    """执行 codegen 的输出。"""
    return execute(
        generated.code,
        generated.source_map,
        input_values=input_values,
    )
