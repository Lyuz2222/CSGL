"""CSGL 流程文件的加载与序列化。

本模块只负责 .snack（JSON）的读写和顶层结构检查，不做连通性、节点度数等
图语义校验；语义校验由 flow_validator 负责。
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any, Mapping

# 节点字段的稳定输出顺序；未列出的字段按名称排序追加在后。
_NODE_FIELD_ORDER = (
    "id",
    "type",
    "x",
    "y",
    "expr",
    "var",
    "cond",
    "func",
    "args",
    "text",
    "expr_lines",
)
_EDGE_FIELD_ORDER = ("from", "to", "label")


class FlowLoadError(ValueError):
    """表示 .snack 文件无法读取或顶层结构不合法。"""


def parse_flow(data: Any) -> dict[str, Any]:
    """检查顶层结构并返回规范化后的流程字典。"""
    if not isinstance(data, Mapping):
        raise FlowLoadError("流程根节点必须是 JSON 对象")

    version = data.get("version")
    if not isinstance(version, str) or not version.strip():
        raise FlowLoadError("顶层字段 version 必须是非空字符串")

    raw_nodes = data.get("nodes")
    if not isinstance(raw_nodes, list):
        raise FlowLoadError("顶层字段 nodes 必须是数组")

    raw_edges = data.get("edges")
    if not isinstance(raw_edges, list):
        raise FlowLoadError("顶层字段 edges 必须是数组")

    nodes: list[dict[str, Any]] = []
    for index, node in enumerate(raw_nodes):
        if not isinstance(node, Mapping):
            raise FlowLoadError(f"nodes[{index}] 必须是 JSON 对象")
        node_id = node.get("id")
        if not isinstance(node_id, str) or not node_id:
            raise FlowLoadError(f"nodes[{index}] 缺少非空字符串字段 id")
        node_type = node.get("type")
        if not isinstance(node_type, str) or not node_type:
            raise FlowLoadError(f"节点“{node_id}”缺少非空字符串字段 type")
        nodes.append(dict(node))

    edges: list[dict[str, Any]] = []
    for index, edge in enumerate(raw_edges):
        if not isinstance(edge, Mapping):
            raise FlowLoadError(f"edges[{index}] 必须是 JSON 对象")
        source = edge.get("from")
        if not isinstance(source, str) or not source:
            raise FlowLoadError(f"edges[{index}] 缺少非空字符串字段 from")
        target = edge.get("to")
        if not isinstance(target, str) or not target:
            raise FlowLoadError(f"edges[{index}] 缺少非空字符串字段 to")
        label = edge.get("label")
        if label is not None and not isinstance(label, str):
            raise FlowLoadError(f"edges[{index}] 的 label 必须是字符串")
        edges.append(dict(edge))

    return {"version": version, "nodes": nodes, "edges": edges}


def load_flow(path: str | Path) -> dict[str, Any]:
    """从 .snack 文件读取并解析流程。"""
    file_path = Path(path)
    try:
        text = file_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise FlowLoadError(f"无法读取流程文件 {file_path}：{exc}") from exc
    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        raise FlowLoadError(
            f"流程文件不是合法 JSON（第 {exc.lineno} 行第 {exc.colno} 列）：{exc.msg}"
        ) from exc
    return parse_flow(data)


def dumps_flow(flow: Mapping[str, Any]) -> str:
    """按确定性顺序序列化流程（nodes 按 id，edges 按 from/to/label）。"""
    nodes = [_ordered_mapping(node, _NODE_FIELD_ORDER) for node in flow.get("nodes", [])]
    nodes.sort(key=lambda node: str(node.get("id", "")))
    edges = [_ordered_mapping(edge, _EDGE_FIELD_ORDER) for edge in flow.get("edges", [])]
    edges.sort(
        key=lambda edge: (
            str(edge.get("from", "")),
            str(edge.get("to", "")),
            str(edge.get("label") or ""),
        )
    )
    ordered = {
        "version": flow.get("version", ""),
        "nodes": nodes,
        "edges": edges,
    }
    return json.dumps(ordered, ensure_ascii=False, indent=2) + "\n"


def dump_flow(flow: Mapping[str, Any], path: str | Path) -> None:
    """按确定性顺序把流程写入 .snack 文件。"""
    Path(path).write_text(dumps_flow(flow), encoding="utf-8")


def _ordered_mapping(data: Mapping[str, Any], preferred: tuple[str, ...]) -> dict[str, Any]:
    """按固定字段顺序重建字典，其余字段按名称排序。"""
    ordered: dict[str, Any] = {}
    for key in preferred:
        if key in data:
            ordered[key] = data[key]
    for key in sorted(data):
        if key not in ordered:
            ordered[key] = data[key]
    return ordered
