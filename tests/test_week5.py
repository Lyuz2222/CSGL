"""第 5 周后端验收：静态托管与 /api/run。"""

from __future__ import annotations

import json
import threading
import urllib.request
from http.server import HTTPServer
from pathlib import Path

from backend.flow_loader import load_flow
from backend.main import CSGLRequestHandler

_ROOT = Path(__file__).resolve().parent.parent


class _QuietHandler(CSGLRequestHandler):
    """测试时关闭 HTTP 访问日志。"""

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        return


def _post_json(url: str, payload: object) -> tuple[int, dict]:
    """发送 JSON POST 并返回 (状态码, 响应字典)。"""
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request) as response:
        return response.status, json.load(response)


def test_static_and_api() -> None:
    """GET / 返回画布，POST /api/run 返回执行结果与节点错误。"""
    server = HTTPServer(("127.0.0.1", 0), _QuietHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{port}"

    try:
        with urllib.request.urlopen(f"{base}/") as response:
            html = response.read().decode("utf-8")
        assert "CSGL" in html and "canvas" in html

        with urllib.request.urlopen(f"{base}/app.js") as response:
            script = response.read().decode("utf-8")
        assert "serializeFlow" in script

        hello = load_flow(_ROOT / "examples" / "hello.snack")
        status, result = _post_json(f"{base}/api/run", hello)
        assert status == 200
        assert result["success"] is True
        assert result["output"].strip() == "你好，CSGL！"

        broken = {
            "version": "0.1",
            "nodes": [
                {"id": "s", "type": "start"},
                {"id": "n_print", "type": "print", "expr": "b"},
                {"id": "e", "type": "end"},
            ],
            "edges": [
                {"from": "s", "to": "n_print"},
                {"from": "n_print", "to": "e"},
            ],
        }
        _status, failure = _post_json(f"{base}/api/run", broken)
        assert failure["success"] is False
        assert failure["node_id"] == "n_print"
        assert "变量未定义" in failure["error"]
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)


def main() -> int:
    """运行第 5 周后端验收。"""
    test_static_and_api()
    print("PASS test_static_and_api")
    print("1 个用例全部通过")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
