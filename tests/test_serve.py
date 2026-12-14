"""serve 的端口探测重试、CI 推断与 --no-browser 回归用例。"""

from __future__ import annotations

import argparse
import errno
import io
from contextlib import redirect_stdout

import backend.main as serve_module


def test_probe_port_retries_address_in_use() -> None:
    """连续两次 EADDRINUSE 后第三次成功，并输出重试进度。"""
    calls = {"count": 0}
    real_server = serve_module._CSGLHTTPServer

    def flaky(address: tuple[str, int], handler: type) -> object:
        calls["count"] += 1
        if calls["count"] < 3:
            raise OSError(errno.EADDRINUSE, "端口被占用")
        return real_server(("127.0.0.1", 0), handler)

    serve_module._CSGLHTTPServer = flaky
    buffer = io.StringIO()
    try:
        with redirect_stdout(buffer):
            server = serve_module._probe_port(0, attempts=3, delay=0)
        assert calls["count"] == 3
        output = buffer.getvalue()
        assert "正在重试 (1/3)" in output
        assert "正在重试 (2/3)" in output
        server.server_close()
    finally:
        serve_module._CSGLHTTPServer = real_server


def test_ci_environment_disables_browser() -> None:
    """CI 环境默认不打开浏览器，显式参数优先。"""
    assert serve_module._should_open_browser(None, {}) is True
    assert serve_module._should_open_browser(None, {"CI": "true"}) is False
    assert serve_module._should_open_browser(None, {"GITHUB_ACTIONS": "true"}) is False
    assert serve_module._should_open_browser(None, {"CI": "false"}) is True
    assert serve_module._should_open_browser(True, {"CI": "true"}) is True
    assert serve_module._should_open_browser(False, {}) is False


def test_retry_arguments_validate() -> None:
    """负数与非数字会被 argparse 拒绝。"""
    for value in ("0", "-1", "abc"):
        try:
            serve_module._positive_int(value)
        except argparse.ArgumentTypeError:
            pass
        else:
            raise AssertionError(f"应拒绝 --retry {value}")
    for value in ("-0.1", "abc", "nan", "inf"):
        try:
            serve_module._non_negative_float(value)
        except argparse.ArgumentTypeError:
            pass
        else:
            raise AssertionError(f"应拒绝 --retry-delay {value}")


def test_serve_no_browser_skips_opener() -> None:
    """open_browser=False 时不创建浏览器定时器。"""
    started: list[float] = []

    class _FakeTimer:
        def __init__(self, interval: float, function: object, args: tuple = ()) -> None:
            self.interval = interval
            self.daemon = False

        def start(self) -> None:
            started.append(self.interval)

    class _FakeServer:
        server_address = ("127.0.0.1", 45678)

        def serve_forever(self) -> None:
            raise KeyboardInterrupt

        def server_close(self) -> None:
            return None

    real_server = serve_module._CSGLHTTPServer
    real_timer = serve_module.threading.Timer
    serve_module._CSGLHTTPServer = lambda address, handler: _FakeServer()
    serve_module.threading.Timer = _FakeTimer
    try:
        assert serve_module._serve(0, open_browser=False) == 0
        assert started == []
        assert serve_module._serve(0, open_browser=True) == 0
        assert started == [serve_module._BROWSER_DELAY_SECONDS]
    finally:
        serve_module._CSGLHTTPServer = real_server
        serve_module.threading.Timer = real_timer


def main() -> int:
    """运行 serve 回归用例。"""
    test_probe_port_retries_address_in_use()
    test_ci_environment_disables_browser()
    test_retry_arguments_validate()
    test_serve_no_browser_skips_opener()
    print("PASS test_probe_port_retries_address_in_use")
    print("PASS test_ci_environment_disables_browser")
    print("PASS test_retry_arguments_validate")
    print("PASS test_serve_no_browser_skips_opener")
    print("4 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
