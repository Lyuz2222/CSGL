"""CSGL 命令行入口与开发用 HTTP 服务。

用法：
  snack run examples/calc.snack [--show-code]
  snack check examples/calc.snack [--show-code]
  snack serve [--port 8000]

也支持 python -m backend 或 python -m backend.main 的等价调用。
"""

from __future__ import annotations

import argparse
import errno
import io
import json
import math
import mimetypes
import os
import sys
import threading
import time
import traceback
import webbrowser
from collections.abc import Mapping
from contextlib import redirect_stdout
from http.server import BaseHTTPRequestHandler, HTTPServer
from importlib.resources import files
from typing import Any
from urllib.parse import unquote

from backend import config
from backend.ast_builder import FlowValidationError, build_ast
from backend.codegen import CodegenError, generate
from backend.error_mapper import (
    CSGLInternalError,
    CSGLRuntimeError,
    run_generated,
)
from backend.executor import NeedInputSignal
from backend.expr_parser import ExpressionSyntaxError
from backend.flow_loader import FlowLoadError, load_flow, parse_flow
from backend.flow_validator import validate_flow
from backend.gral_adapter import export_gral, import_gral

_WEB_ROOT = files("backend").joinpath("web")
_MAX_REQUEST_BYTES = 1_000_000
_BROWSER_DELAY_SECONDS = 0.5
_RETRY_ATTEMPTS = 5
_RETRY_DELAY_SECONDS = 0.2
_WINERROR_ADDRESS_IN_USE = 10048
_CI_MARKERS = (
    "GITHUB_ACTIONS",
    "GITLAB_CI",
    "JENKINS_URL",
    "BUILDKITE",
    "CIRCLECI",
    "TRAVIS",
    "TF_BUILD",
    "TEAMCITY_VERSION",
)


def _env_flag(value: str | None) -> bool:
    """判断环境变量值是否表示“开启”。"""
    return value is not None and value.strip().lower() not in {"", "0", "false", "no"}


def _is_ci_environment(environ: Mapping[str, str]) -> bool:
    """判断环境变量是否表示常见 CI 环境。"""
    if _env_flag(environ.get("CI")):
        return True
    return any(_env_flag(environ.get(name)) for name in _CI_MARKERS)


def _should_open_browser(
    explicit: bool | None, environ: Mapping[str, str] | None = None
) -> bool:
    """决定是否打开浏览器：显式参数优先，否则 CI 环境自动关闭。"""
    if explicit is not None:
        return explicit
    return not _is_ci_environment(os.environ if environ is None else environ)


def _positive_int(value: str) -> int:
    """解析正整数，非法时抛出 argparse 错误。"""
    try:
        parsed = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"必须是整数：{value}") from exc
    if parsed < 1:
        raise argparse.ArgumentTypeError(f"必须大于等于 1：{value}")
    return parsed


def _non_negative_float(value: str) -> float:
    """解析非负有限浮点数，非法时抛出 argparse 错误。"""
    try:
        parsed = float(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"必须是数字：{value}") from exc
    if not math.isfinite(parsed) or parsed < 0:
        raise argparse.ArgumentTypeError(f"必须是非负有限数字：{value}")
    return parsed


def main(argv: list[str] | None = None) -> int:
    """解析命令并执行 run/check/serve，返回进程退出码。"""
    arguments = list(sys.argv[1:] if argv is None else argv)
    command = "run"
    if arguments and arguments[0] in {"run", "check", "serve"}:
        command = arguments.pop(0)

    parser = argparse.ArgumentParser(
        prog="snack",
        description="运行、检查或可视化开发 CSGL 流程",
    )
    parser.add_argument("path", nargs="?", help=".snack 流程文件（serve 时可省略）")
    parser.add_argument(
        "--show-code",
        action="store_true",
        help="run 时先打印生成的 Python 代码与 source_map",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=8000,
        help="serve 监听端口（默认 8000）",
    )
    browser_group = parser.add_mutually_exclusive_group()
    browser_group.add_argument(
        "--browser",
        dest="browser",
        action="store_true",
        default=None,
        help="serve 时强制打开浏览器（覆盖 CI 推断）",
    )
    browser_group.add_argument(
        "--no-browser",
        dest="browser",
        action="store_false",
        default=None,
        help="serve 时不自动打开浏览器（适合 CI / 无桌面环境）",
    )
    parser.add_argument(
        "--retry",
        type=_positive_int,
        default=_RETRY_ATTEMPTS,
        metavar="N",
        help=f"serve 端口占用的最大尝试次数（默认 {_RETRY_ATTEMPTS}）",
    )
    parser.add_argument(
        "--retry-delay",
        type=_non_negative_float,
        default=_RETRY_DELAY_SECONDS,
        metavar="SECONDS",
        help=f"serve 重试间隔秒数（默认 {_RETRY_DELAY_SECONDS}）",
    )
    args = parser.parse_args(arguments)

    if command == "serve":
        return _serve(
            args.port,
            open_browser=_should_open_browser(args.browser),
            attempts=args.retry,
            delay=args.retry_delay,
        )
    if args.path is None:
        parser.error("缺少 .snack 流程文件")
    if command == "check":
        return _check(args.path, show_code=args.show_code)
    return _run(args.path, show_code=args.show_code)


def _run(path: str, *, show_code: bool) -> int:
    """生成并执行流程，错误统一转为中文提示。"""
    program = _load_program(path)
    if program is None:
        return 1

    try:
        generated = generate(program)
    except CodegenError as exc:
        print(f"[CSGL 内部错误] 代码生成失败：{exc}", file=sys.stderr)
        return 1

    if show_code:
        print("# ---- generated Python ----")
        print(generated.code, end="")
        print("# ---- source_map ----")
        for line, node_id in sorted(generated.source_map.items()):
            print(f"# {line}: {node_id}")
        print("# --------------------------")

    try:
        run_generated(generated)
    except CSGLRuntimeError as exc:
        print(exc.issue.message, file=sys.stderr)
        return 1
    except NeedInputSignal as exc:
        print(
            f"需要输入“{exc.prompt}”，请使用画布或桌面端运行。",
            file=sys.stderr,
        )
        return 1
    except CSGLInternalError as exc:
        print(f"[CSGL 内部错误] {exc}", file=sys.stderr)
        return 1
    return 0


def _check(path: str, *, show_code: bool = False) -> int:
    """静态检查流程：L1 校验 + 表达式解析，不执行。"""
    try:
        flow = load_flow(path)
    except FlowLoadError as exc:
        print(exc, file=sys.stderr)
        return 1

    issues = validate_flow(flow)
    if issues:
        for issue in issues:
            print(f"[{issue.code}] {issue.message}", file=sys.stderr)
        return 1

    try:
        program = build_ast(flow)
    except ExpressionSyntaxError as exc:
        print(exc.issue.message, file=sys.stderr)
        return 1

    if show_code:
        try:
            generated = generate(program)
        except CodegenError as exc:
            print(f"[CSGL 内部错误] 代码生成失败：{exc}", file=sys.stderr)
            return 1
        print(generated.code, end="")

    print("OK")
    return 0


def _load_program(path: str):
    """加载并构建 AST；失败时打印 L1/L2 中文错误并返回 None。"""
    try:
        flow = load_flow(path)
    except FlowLoadError as exc:
        print(exc, file=sys.stderr)
        return None

    try:
        return build_ast(flow)
    except FlowValidationError as exc:
        for issue in exc.issues:
            print(f"[{issue.code}] {issue.message}", file=sys.stderr)
        return None
    except ExpressionSyntaxError as exc:
        print(exc.issue.message, file=sys.stderr)
        return None


def _prepare_program(
    payload: dict[str, Any],
) -> tuple[Any | None, dict[str, Any] | None]:
    """解析并构建 AST；失败时返回 (None, 前端错误响应)。"""
    try:
        flow = parse_flow(payload)
    except FlowLoadError as exc:
        return None, {"success": False, "error": str(exc), "node_id": ""}

    try:
        program = build_ast(flow)
    except FlowValidationError as exc:
        issue = exc.issues[0]
        return None, {
            "success": False,
            "error": issue.message,
            "node_id": issue.node_id,
        }
    except ExpressionSyntaxError as exc:
        return None, {
            "success": False,
            "error": exc.issue.message,
            "node_id": exc.issue.node_id,
        }
    return program, None


def _codegen_snack(payload: dict[str, Any]) -> dict[str, Any]:
    """只生成 Python 代码与 source_map，不执行。"""
    program, error = _prepare_program(payload)
    if program is None:
        return error or {"success": False, "error": "内部错误：缺少 AST", "node_id": ""}

    try:
        generated = generate(program)
    except CodegenError as exc:
        return {"success": False, "error": f"[CSGL 内部错误] {exc}", "node_id": ""}
    return {
        "success": True,
        "code": generated.code,
        "source_map": generated.source_map,
    }


def _run_snack(payload: dict[str, Any]) -> dict[str, Any]:
    """执行一份 .snack 数据，返回含代码与 source_map 的 JSON 结果。"""
    program, error = _prepare_program(payload)
    if program is None:
        return error or {"success": False, "error": "内部错误：缺少 AST", "node_id": ""}

    try:
        generated = generate(program)
    except CodegenError as exc:
        return {"success": False, "error": f"[CSGL 内部错误] {exc}", "node_id": ""}

    raw_inputs = payload.get("input_values", [])
    if not isinstance(raw_inputs, list) or any(
        not isinstance(value, str) for value in raw_inputs
    ):
        return {
            "success": False,
            "error": "input_values 必须是字符串数组",
            "node_id": "",
        }
    input_values = list(raw_inputs)
    debug = bool(payload.get("debug", False))
    max_steps = payload.get("max_steps")
    if isinstance(max_steps, bool) or not isinstance(max_steps, int) or max_steps < 1:
        max_steps = None
    else:
        max_steps = min(max_steps, config.debug_max_steps())
    trace_sink: list[dict[str, Any]] = []
    warning_sink: list[str] = []

    def trace_fields() -> dict[str, Any]:
        """调试模式下附加 trace 与 warning。"""
        if not debug:
            return {}
        fields: dict[str, Any] = {"trace": trace_sink}
        if warning_sink:
            fields["trace_warning"] = warning_sink[0]
        return fields

    buffer = io.StringIO()
    try:
        with redirect_stdout(buffer):
            run_generated(
                generated,
                input_values=input_values,
                debug=debug,
                max_steps=max_steps,
                trace_sink=trace_sink,
                warning_sink=warning_sink,
            )
    except NeedInputSignal as exc:
        return {
            "success": False,
            "need_input": True,
            "prompt": exc.prompt,
            "node_id": exc.node_id,
            "input_count": len(input_values),
            "output": buffer.getvalue(),
            **trace_fields(),
        }
    except CSGLRuntimeError as exc:
        return {
            "success": False,
            "error": exc.issue.message,
            "node_id": exc.issue.node_id,
            **trace_fields(),
        }
    except CSGLInternalError as exc:
        return {
            "success": False,
            "error": f"[CSGL 内部错误] {exc}",
            "node_id": "",
            **trace_fields(),
        }
    return {
        "success": True,
        "output": buffer.getvalue(),
        "code": generated.code,
        "source_map": generated.source_map,
        **trace_fields(),
    }


class _CSGLHTTPServer(HTTPServer):
    """Windows 上关闭地址复用，避免端口冲突被静默忽略。"""

    allow_reuse_address = sys.platform != "win32"


def _is_address_in_use(exc: OSError) -> bool:
    """判断 OSError 是否表示端口已被占用。"""
    return (
        exc.errno == errno.EADDRINUSE
        or getattr(exc, "winerror", None) == _WINERROR_ADDRESS_IN_USE
    )


def _show_retry_progress(port: int, attempt: int, attempts: int) -> None:
    """输出端口重试进度，TTY 下原地刷新。"""
    message = f"端口 {port} 暂不可用，正在重试 ({attempt}/{attempts})..."
    if sys.stdout.isatty():
        sys.stdout.write(f"\r{message}")
    else:
        sys.stdout.write(f"{message}\n")
    sys.stdout.flush()


def _clear_retry_progress() -> None:
    """清除 TTY 下的重试进度行。"""
    if sys.stdout.isatty():
        sys.stdout.write("\r" + " " * 80 + "\r")
        sys.stdout.flush()


def _probe_port(
    port: int,
    *,
    attempts: int = _RETRY_ATTEMPTS,
    delay: float = _RETRY_DELAY_SECONDS,
) -> _CSGLHTTPServer:
    """带重试地探测并占用 127.0.0.1:port，成功返回 server，失败抛出最后的 OSError。"""
    last_error: OSError | None = None
    progress_shown = False
    for attempt in range(1, attempts + 1):
        try:
            server = _CSGLHTTPServer(("127.0.0.1", port), CSGLRequestHandler)
        except OSError as exc:
            if not _is_address_in_use(exc):
                if progress_shown:
                    _clear_retry_progress()
                raise
            last_error = exc
            if attempt < attempts:
                _show_retry_progress(port, attempt, attempts)
                progress_shown = True
                time.sleep(delay)
        else:
            if progress_shown:
                _clear_retry_progress()
            return server
    if progress_shown:
        _clear_retry_progress()
    if last_error is None:
        raise OSError(errno.EADDRINUSE, f"端口 {port} 不可用")
    raise last_error


def _serve(
    port: int,
    *,
    open_browser: bool = True,
    attempts: int = _RETRY_ATTEMPTS,
    delay: float = _RETRY_DELAY_SECONDS,
) -> int:
    """启动开发用 HTTP 服务，可选延迟打开画布并托管打包的 web 资源。"""
    try:
        server = _probe_port(port, attempts=attempts, delay=delay)
    except OSError as exc:
        print(
            f"[CSGL 错误] 无法监听 127.0.0.1:{port}，端口可能已被占用"
            f"（已尝试 {attempts} 次）。"
            f"请换一个端口，例如：snack serve --port {port + 1}",
            file=sys.stderr,
        )
        print(f"详细信息：{exc}", file=sys.stderr)
        return 1

    url = f"http://127.0.0.1:{server.server_address[1]}/"
    print(f"CSGL 画布服务已启动：{url}")
    print("按 Ctrl+C 停止。")

    if open_browser:
        opener = threading.Timer(
            _BROWSER_DELAY_SECONDS, webbrowser.open, args=(url,)
        )
        opener.daemon = True
        opener.start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n服务已停止。")
    finally:
        server.server_close()
    return 0


class CSGLRequestHandler(BaseHTTPRequestHandler):
    """托管打包的 web 静态文件并处理 POST /api/run。"""

    server_version = "CSGLDev/0.1"

    def do_GET(self) -> None:  # noqa: N802 - http.server 约定
        """返回健康检查或 web 资源，根路径映射到 index.html。"""
        request_path = unquote(self.path.split("?", 1)[0])
        if request_path == "/health":
            self._send_json(200, {"status": "ok"})
            return
        parts = [part for part in request_path.split("/") if part not in {"", "."}]
        if not parts:
            parts = ["index.html"]
        if any(part == ".." or "\\" in part or ":" in part for part in parts):
            self.send_error(404, "Not Found")
            return

        resource = _WEB_ROOT.joinpath(*parts)
        if not resource.is_file():
            self.send_error(404, "Not Found")
            return

        content = resource.read_bytes()
        mime, _ = mimetypes.guess_type(resource.name)
        content_type = mime or "application/octet-stream"
        if content_type.startswith("text/"):
            content_type += "; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_OPTIONS(self) -> None:  # noqa: N802 - http.server 约定
        """响应能力探测请求。"""
        try:
            self.send_response(204)
            self.send_header("Allow", "GET, POST, OPTIONS")
            self.send_header("Content-Length", "0")
            self.end_headers()
        except Exception as exc:  # noqa: BLE001 - 兜底避免空响应
            self._report_failure(exc)

    def do_POST(self) -> None:  # noqa: N802 - http.server 约定
        """接收 .snack JSON 并返回执行结果或生成代码。"""
        try:
            path = self.path.split("?", 1)[0]
            if path == "/api/run":
                self._handle_run_request()
            elif path == "/api/codegen":
                self._handle_codegen_request()
            elif path == "/api/gral/export":
                self._handle_gral_export()
            elif path == "/api/gral/import":
                self._handle_gral_import()
            else:
                self._send_json(
                    404,
                    {
                        "success": False,
                        "error": f"未知接口：{path}",
                        "node_id": "",
                    },
                )
        except Exception as exc:  # noqa: BLE001 - 兜底避免空响应
            self._report_failure(exc)

    def _report_failure(self, exc: BaseException) -> None:
        """打印异常并尽量返回 500 JSON，避免空响应。"""
        traceback.print_exc(file=sys.stderr)
        try:
            self._send_json(
                500,
                {
                    "success": False,
                    "error": f"[CSGL 内部错误] {exc}",
                    "node_id": "",
                },
            )
        except Exception:  # noqa: BLE001 - 连接可能已断开
            traceback.print_exc(file=sys.stderr)

    def _read_payload(self) -> dict[str, Any] | None:
        """读取并解析 JSON 请求体；失败时已发送错误响应并返回 None。"""
        raw_length = self.headers.get("Content-Length")
        try:
            length = int(raw_length) if raw_length is not None else 0
        except ValueError:
            self._send_json(
                400,
                {"success": False, "error": "Content-Length 不合法", "node_id": ""},
            )
            return None
        if length <= 0 or length > _MAX_REQUEST_BYTES:
            self._send_json(
                400,
                {
                    "success": False,
                    "error": f"请求体长度不合法：{length}",
                    "node_id": "",
                },
            )
            return None
        body = self.rfile.read(length)
        try:
            payload = json.loads(body.decode("utf-8"))
            if isinstance(payload, str):
                payload = json.loads(payload)
            if not isinstance(payload, dict):
                raise ValueError("请求体必须是 .snack JSON 对象")
        except (UnicodeDecodeError, ValueError) as exc:
            self._send_json(
                400,
                {
                    "success": False,
                    "error": f"请求 JSON 不合法：{exc}",
                    "node_id": "",
                },
            )
            return None
        return payload

    def _handle_run_request(self) -> None:
        """读取请求体并执行 .snack，供 Web 与 Sidecar 复用。"""
        payload = self._read_payload()
        if payload is not None:
            self._send_json(200, _run_snack(payload))

    def _handle_codegen_request(self) -> None:
        """读取请求体并只生成代码，供代码预览使用。"""
        payload = self._read_payload()
        if payload is not None:
            self._send_json(200, _codegen_snack(payload))

    def _handle_gral_export(self) -> None:
        """把当前流程导出为 GRAL 文本。"""
        payload = self._read_payload()
        if payload is None:
            return
        try:
            result = export_gral(payload)
        except Exception as exc:  # noqa: BLE001 - 适配层失败不静默断连
            self._send_json(
                500,
                {"ok": False, "error": f"[CSGL 内部错误] {exc}"},
            )
            return
        self._send_json(200, result)

    def _handle_gral_import(self) -> None:
        """把 GRAL 文本导入为流程；失败时返回结构化错误。"""
        payload = self._read_payload()
        if payload is None:
            return
        text = payload.get("text")
        if not isinstance(text, str):
            self._send_json(
                400,
                {"success": False, "error": "缺少 text 字段"},
            )
            return
        self._send_json(200, import_gral(text))

    def _send_json(self, status: int, data: dict[str, Any]) -> None:
        """发送 UTF-8 JSON 响应。"""
        content = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self._send_extra_headers()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def _send_extra_headers(self) -> None:
        """子类可扩展的响应头钩子。"""
        return


if __name__ == "__main__":
    raise SystemExit(main())
