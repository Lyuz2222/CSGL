"""CSGL 与 GRAL 的保守适配层。

当前只支持 CSGL 默认的线性导出格式；拿到同学提供的正式 .gral
样例后，只需替换 export_gral / import_gral 的内部实现。
"""

from __future__ import annotations

import heapq
import json
from typing import Any, Mapping

HEADER = "# CSGL -> GRAL export"
VERSION_LINE = "# version: 0.1"
NONLINEAR_MARK = "# [CSGL] 非线性控制流暂不能无损导出到 .gral"
NONLINEAR_TYPES = frozenset(
    {
        "if",
        "loop",
        "for_range",
        "func_def",
        "return",
        "break_node",
        "continue_node",
    }
)


def _topological_order(
    nodes: list[Mapping[str, Any]], edges: list[Mapping[str, Any]]
) -> list[str]:
    """Kahn 拓扑排序，同层按节点 id 字典序；有环时返回空列表。"""
    ids = sorted(str(node.get("id", "")) for node in nodes)
    outgoing: dict[str, list[str]] = {node_id: [] for node_id in ids}
    indegree: dict[str, int] = {node_id: 0 for node_id in ids}
    for edge in edges:
        source = str(edge.get("from", ""))
        target = str(edge.get("to", ""))
        if source in outgoing and target in indegree:
            outgoing[source].append(target)
            indegree[target] += 1

    queue = [node_id for node_id in ids if indegree[node_id] == 0]
    heapq.heapify(queue)
    order: list[str] = []
    while queue:
        current = heapq.heappop(queue)
        order.append(current)
        for target in sorted(outgoing[current]):
            indegree[target] -= 1
            if indegree[target] == 0:
                heapq.heappush(queue, target)
    return order if len(order) == len(ids) else []


def _is_linear(
    nodes: list[Mapping[str, Any]],
    edges: list[Mapping[str, Any]],
    order: list[str],
) -> bool:
    """判断流程是否能安全表示为一条线性执行序列。"""
    if any(node.get("type") in NONLINEAR_TYPES for node in nodes):
        return False
    if not order or len(order) != len(nodes):
        return False
    outgoing: dict[str, int] = {node_id: 0 for node_id in order}
    incoming: dict[str, int] = {node_id: 0 for node_id in order}
    pairs = set()
    for edge in edges:
        source = str(edge.get("from", ""))
        target = str(edge.get("to", ""))
        if source not in outgoing or target not in incoming:
            continue
        outgoing[source] += 1
        incoming[target] += 1
        pairs.add((source, target))
    if any(count > 1 for count in outgoing.values()):
        return False
    if any(count > 1 for count in incoming.values()):
        return False
    return all(
        (source, target) in pairs
        for source, target in zip(order, order[1:])
    )


def _node_line(node: Mapping[str, Any]) -> str:
    """序列化一行节点定义。"""
    fields = []
    for key, value in sorted(node.items()):
        if key in {"id", "type"}:
            continue
        fields.append(f"{key}={json.dumps(value, ensure_ascii=False)}")
    suffix = f" {' '.join(fields)}" if fields else ""
    return f"NODE {node.get('id')} {node.get('type')}{suffix}"


def export_gral(snack_payload: Mapping[str, Any]) -> str:
    """把 .snack 导出为保守的可读 GRAL 文本。"""
    nodes = list(snack_payload.get("nodes", []))
    edges = list(snack_payload.get("edges", []))
    order = _topological_order(nodes, edges)

    lines = [HEADER, VERSION_LINE]
    for node in sorted(nodes, key=lambda item: str(item.get("id", ""))):
        lines.append(_node_line(node))
        if node.get("type") in NONLINEAR_TYPES:
            lines.append(f"  {NONLINEAR_MARK}（节点 {node.get('id')}）")

    if order and _is_linear(nodes, edges, order):
        lines.append("ORDER: " + " -> ".join(order))
    else:
        lines.append("# ORDER 省略：含非线性控制流或分支，不能安全线性化")
    return "\n".join(lines) + "\n"


def _split_fields(text: str) -> list[str]:
    """按空格切分字段，但保留 JSON 字符串/数组内部的空格。"""
    parts: list[str] = []
    current: list[str] = []
    depth = 0
    in_string = False
    escaped = False
    for char in text:
        if in_string:
            current.append(char)
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
        elif char == '"':
            in_string = True
            current.append(char)
        elif char in "[{(":
            depth += 1
            current.append(char)
        elif char in "]})":
            depth -= 1
            current.append(char)
        elif char == " " and depth == 0:
            if current:
                parts.append("".join(current))
                current = []
        else:
            current.append(char)
    if current:
        parts.append("".join(current))
    return parts


def import_gral(text: str) -> dict[str, Any]:
    """解析默认 GRAL 导出格式，返回 {ok, flow} 或 {ok: false, error}。"""
    lines = text.splitlines()
    if not any(line.strip() == HEADER for line in lines):
        return {"ok": False, "error": "无法识别的 .gral 格式，请提供格式样例"}

    nodes: list[dict[str, Any]] = []
    order: list[str] | None = None
    for raw_line in lines:
        line = raw_line.strip()
        if line.startswith("NODE "):
            parts = line.split(" ", 3)
            if len(parts) < 3:
                continue
            node: dict[str, Any] = {"id": parts[1], "type": parts[2]}
            if len(parts) == 4:
                for token in _split_fields(parts[3]):
                    key, separator, value = token.partition("=")
                    if not separator:
                        continue
                    try:
                        node[key] = json.loads(value)
                    except json.JSONDecodeError:
                        node[key] = value
            nodes.append(node)
        elif line.startswith("ORDER:"):
            order = [
                item.strip()
                for item in line[len("ORDER:") :].split("->")
                if item.strip()
            ]
        elif NONLINEAR_MARK in line:
            return {
                "ok": False,
                "error": "该 .gral 含非线性控制流，暂不能无损导入",
            }

    if not nodes or not order:
        return {"ok": False, "error": "无法识别的 .gral 格式，请提供格式样例"}

    by_id = {str(node["id"]): node for node in nodes}
    if any(node_id not in by_id for node_id in order):
        return {"ok": False, "error": "ORDER 引用了未定义的节点"}

    for index, node_id in enumerate(order):
        node = by_id[node_id]
        node.setdefault("x", 80)
        node.setdefault("y", 80 + index * 120)

    edges = [
        {"from": source, "to": target}
        for source, target in zip(order, order[1:])
    ]
    return {
        "ok": True,
        "flow": {"version": "0.1", "nodes": nodes, "edges": edges},
    }
