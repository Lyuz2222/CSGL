"""CSGL 测试包。"""

import sys

# Windows 控制台可能使用 cp1252/cp936；统一为 UTF-8，避免中文断言信息打印失败。
for _stream in (sys.stdout, sys.stderr):
    if _stream is not None and hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8")
