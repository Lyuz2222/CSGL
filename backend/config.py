"""发行版模式配置：standard / edu / experimental。"""

from __future__ import annotations

import os
from typing import Final

STANDARD: Final = "standard"
EDU: Final = "edu"
EXPERIMENTAL: Final = "experimental"
DEFAULT_MODE: Final = STANDARD
VALID_MODES: Final = frozenset({STANDARD, EDU, EXPERIMENTAL})

EDU_TIMEOUT_SECONDS: Final = 3.0
EXPERIMENTAL_TIMEOUT_SECONDS: Final = 10.0
DEBUG_MAX_STEPS: Final = {
    "edu": 500,
    "standard": 2000,
    "experimental": 5000,
}

BASE_BUILTIN_NAMES: Final = (
    "print",
    "len",
    "range",
    "str",
    "int",
    "float",
    "bool",
    "abs",
    "min",
    "max",
    "input",
)
EXPERIMENTAL_BUILTIN_NAMES: Final = (
    "sorted",
    "sum",
    "enumerate",
    "zip",
    "round",
    "pow",
)

# 教育版不允许出现的高级节点。
EDU_BLOCKED_NODE_TYPES: Final = frozenset({"call", "network", "file"})

FUNCTION_NODE_TYPES: Final = frozenset({"func_def", "return", "call_func"})
EXPERIMENTAL_NODE_TYPES: Final = frozenset(
    {
        "for_range",
        "break_node",
        "continue_node",
        "list_create",
        "list_set",
        "list_len",
        "list_pop",
        "list_sort",
        "list_slice",
        "dict_create",
        "dict_set",
        "dict_get",
        "dict_has",
        "math_advanced",
        "string_op",
        "type_convert",
        "assert_node",
    }
)


def allows_functions() -> bool:
    """当前版本是否允许自定义函数。"""
    return current_mode() in {STANDARD, EXPERIMENTAL}


def allows_experimental_nodes() -> bool:
    """当前版本是否允许实验性节点。"""
    return current_mode() == EXPERIMENTAL


def current_mode() -> str:
    """读取 CSGL_MODE，非法值回退 standard。"""
    value = os.environ.get("CSGL_MODE", DEFAULT_MODE).strip().lower()
    return value if value in VALID_MODES else DEFAULT_MODE


def is_edu() -> bool:
    """是否为教育版。"""
    return current_mode() == EDU


def is_experimental() -> bool:
    """是否为实验版。"""
    return current_mode() == EXPERIMENTAL


def execution_timeout() -> float | None:
    """返回当前模式的执行超时秒数；standard 不限制。"""
    mode = current_mode()
    if mode == EDU:
        return EDU_TIMEOUT_SECONDS
    if mode == EXPERIMENTAL:
        return EXPERIMENTAL_TIMEOUT_SECONDS
    return None


def safe_builtin_names() -> tuple[str, ...]:
    """返回当前模式允许的内建函数白名单。"""
    if is_experimental():
        return BASE_BUILTIN_NAMES + EXPERIMENTAL_BUILTIN_NAMES
    return BASE_BUILTIN_NAMES


def debug_max_steps() -> int:
    """返回当前模式允许记录的最大调试步数。"""
    return DEBUG_MAX_STEPS.get(current_mode(), DEBUG_MAX_STEPS["standard"])
