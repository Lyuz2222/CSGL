"""Tauri Sidecar 入口：只提供 CSGL HTTP API，不托管静态文件。

启动后会在 stdout 打印一行 ``CSGL_SIDECAR_PORT=<port>``，
供 Tauri（Rust）读取实际监听的端口。
"""

from __future__ import annotations

import argparse
import hmac
import os
import signal
import sys
import traceback
from http.server import ThreadingHTTPServer
from types import FrameType

from backend.main import CSGLRequestHandler

DEFAULT_PORT = 52800
_PORT_PREFIX = "CSGL_SIDECAR_PORT="
_AUTH_TOKEN = ""
_AUTH_DISABLED = False


class SidecarHandler(CSGLRequestHandler):
    """在 CSGL API 基础上增加 CORS 与 /api/execute 别名。"""

    def do_OPTIONS(self) -> None:  # noqa: N802 - http.server 约定
        """响应 CORS 预检；异常转成 500 JSON，避免连接被静默断开。"""
        try:
            self.send_response(204)
            self._send_extra_headers()
            self.send_header("Access-Control-Max-Age", "600")
            self.send_header("Content-Length", "0")
            self.end_headers()
        except Exception as exc:  # noqa: BLE001 - 兜底避免空响应
            self._report_failure(exc)

    def do_GET(self) -> None:  # noqa: N802 - http.server 约定
        """提供健康检查，不托管静态资源。"""
        try:
            path = self.path.split("?", 1)[0]
            if path == "/health":
                self._send_json(200, {"status": "ok"})
                return
            print(
                f"[CSGL] 未知 GET {path}"
                f"（User-Agent: {self.headers.get('User-Agent', '')}）",
                file=sys.stderr,
            )
            self._send_json(
                404,
                {"success": False, "error": "未知接口", "node_id": ""},
            )
        except Exception as exc:  # noqa: BLE001 - 兜底避免空响应
            self._report_failure(exc)

    def do_POST(self) -> None:  # noqa: N802 - http.server 约定
        """处理 /api/run 与 /api/execute；异常统一返回 500。"""
        try:
            self._handle_post()
        except Exception as exc:  # noqa: BLE001 - 兜底避免空响应
            self._report_failure(exc)

    def _handle_post(self) -> None:
        """鉴权、路由并执行 .snack 或生成代码。"""
        if not self._authorized():
            self._send_json(
                403,
                {"success": False, "error": "鉴权失败", "node_id": ""},
            )
            return

        path = self.path.split("?", 1)[0]
        print(f"[CSGL] POST {path}", file=sys.stderr)
        if path in {"/api/run", "/api/execute"}:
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

    def _authorized(self) -> bool:
        """校验 X-CSGL-Token；测试时可用 CSGL_DISABLE_AUTH=1 放行。"""
        if _AUTH_DISABLED or not _AUTH_TOKEN:
            return True
        provided = self.headers.get("X-CSGL-Token", "")
        return hmac.compare_digest(provided, _AUTH_TOKEN)

    def _send_extra_headers(self) -> None:
        """为 Tauri 前端补充跨域响应头。"""
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header(
            "Access-Control-Allow-Headers", "Content-Type, X-CSGL-Token"
        )
        self.send_header("Access-Control-Allow-Private-Network", "true")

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


def _port(value: str) -> int:
    """解析 0-65535 的端口，非法时抛出 argparse 错误。"""
    try:
        parsed = int(value)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(f"必须是整数：{value}") from exc
    if not 0 <= parsed <= 65535:
        raise argparse.ArgumentTypeError(f"端口必须在 0-65535 之间：{value}")
    return parsed


def _build_parser() -> argparse.ArgumentParser:
    """构造 Sidecar 命令行解析器。"""
    parser = argparse.ArgumentParser(
        prog="csgl-server",
        description="CSGL Tauri Sidecar HTTP 服务",
    )
    parser.add_argument(
        "--port",
        type=_port,
        default=DEFAULT_PORT,
        help=f"监听端口，0 表示自动分配（默认 {DEFAULT_PORT}）",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    """启动 Sidecar 服务并把实际端口打印到 stdout。"""
    global _AUTH_TOKEN, _AUTH_DISABLED
    args = _build_parser().parse_args(argv)
    _AUTH_TOKEN = os.environ.get("CSGL_AUTH_TOKEN", "")
    _AUTH_DISABLED = os.environ.get("CSGL_DISABLE_AUTH", "") == "1"
    if _AUTH_DISABLED:
        print(
            "[CSGL] 警告：Token 鉴权已通过 CSGL_DISABLE_AUTH=1 临时关闭",
            file=sys.stderr,
        )

    try:
        server = ThreadingHTTPServer(("127.0.0.1", args.port), SidecarHandler)
    except OSError as exc:
        print(f"[CSGL 错误] 无法监听 127.0.0.1:{args.port}：{exc}", file=sys.stderr)
        return 1

    port = server.server_address[1]
    print(f"{_PORT_PREFIX}{port}", flush=True)

    def _stop(signum: int, frame: FrameType | None) -> None:
        raise KeyboardInterrupt

    signal.signal(signal.SIGINT, _stop)
    if hasattr(signal, "SIGTERM"):
        signal.signal(signal.SIGTERM, _stop)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
