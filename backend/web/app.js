"use strict";

/*
 * 架构约定：视口位置（pan）、缩放（zoom）、惯性速度与过渡动画
 * 均属于纯 UI 状态，严禁写入 .snack 文件的 schema 中，
 * 以保持流程图数据与视图分离。
 */

const SVG_NS = "http://www.w3.org/2000/svg";

const NODE_TYPES = {
  start: { label: "开始", fields: [] },
  end: { label: "结束", fields: [] },
  assign: { label: "赋值", fields: ["var", "expr"] },
  print: { label: "打印", fields: ["expr"] },
  if: { label: "如果", fields: ["cond"] },
  loop: { label: "循环", fields: ["cond"] },
  call: { label: "调用", fields: ["func", "args"] },
  comment: { label: "注释", fields: ["text"] },
  input: { label: "输入", fields: ["var", "prompt"] },
  math: { label: "运算", fields: ["var", "left", "op", "right"] },
  list_append: { label: "列表追加", fields: ["list_name", "value"] },
  list_get: { label: "列表取值", fields: ["list_name", "index", "var"] },
  func_def: { label: "函数定义", fields: ["name", "params"] },
  return: { label: "返回", fields: ["expr"] },
  call_func: { label: "函数调用", fields: ["func", "args", "var"] },
  for_range: { label: "计数循环", fields: ["var", "start", "end", "step"] },
  break_node: { label: "跳出循环", fields: [] },
  continue_node: { label: "继续下一次", fields: [] },
  list_create: { label: "创建列表", fields: ["var", "items"] },
  list_set: { label: "列表写入", fields: ["list_name", "index", "expr"] },
  list_len: { label: "列表长度", fields: ["var", "list_name"] },
  list_pop: { label: "列表弹出", fields: ["var", "list_name", "index"] },
  list_sort: { label: "列表排序", fields: ["list_name", "reverse"] },
  list_slice: { label: "列表切片", fields: ["var", "list_name", "start", "end"] },
  dict_create: { label: "创建字典", fields: ["var", "entries"] },
  dict_set: { label: "字典写入", fields: ["dict_name", "key_expr", "value_expr"] },
  dict_get: { label: "字典取值", fields: ["var", "dict_name", "key_expr", "default"] },
  dict_has: { label: "字典判断", fields: ["var", "dict_name", "key_expr"] },
  math_advanced: { label: "高级运算", fields: ["var", "op", "operands"] },
  string_op: { label: "字符串运算", fields: ["var", "op", "left", "right"] },
  type_convert: { label: "类型转换", fields: ["var", "target", "expr"] },
  assert_node: { label: "断言", fields: ["cond", "message"] },
};

const DEFAULT_FIELDS = {
  assign: { var: "a", expr: "1" },
  print: { expr: '"hello"' },
  if: { cond: "a > 0" },
  loop: { cond: "a > 0" },
  call: { func: "print", args: [] },
  comment: { text: "注释" },
  input: { var: "name", prompt: "请输入姓名" },
  math: { var: "total", left: "a", op: "+", right: "b" },
  list_append: { list_name: "items", value: '"apple"' },
  list_get: { list_name: "items", index: "0", var: "first" },
  func_def: { name: "add", params: ["a", "b"] },
  return: { expr: "a + b" },
  call_func: { func: "add", args: ["1", "2"], var: "result" },
  for_range: { var: "i", start: "0", end: "5", step: "" },
  break_node: {},
  continue_node: {},
  list_create: { var: "items", items: ["1", "2"] },
  list_set: { list_name: "items", index: "0", expr: "9" },
  list_len: { var: "count", list_name: "items" },
  list_pop: { var: "last", list_name: "items", index: "" },
  list_sort: { list_name: "items", reverse: false },
  list_slice: { var: "part", list_name: "items", start: "0", end: "2" },
  dict_create: {
    var: "scores",
    entries: [{ key_expr: '"math"', value_expr: "90" }],
  },
  dict_set: { dict_name: "scores", key_expr: '"english"', value_expr: "85" },
  dict_get: {
    var: "score",
    dict_name: "scores",
    key_expr: '"math"',
    default: "0",
  },
  dict_has: { var: "has_math", dict_name: "scores", key_expr: '"math"' },
  math_advanced: { var: "value", op: "pow", operands: ["2", "3"] },
  string_op: { var: "text", op: "upper", left: '"hello"', right: "" },
  type_convert: { var: "number", target: "int", expr: '"42"' },
  assert_node: { cond: "score >= 60", message: "成绩必须及格" },
};

// 这个 state 就是 .snack 的内存形态：version / nodes / edges。
const state = {
  version: "0.1",
  nodes: [],
  edges: [],
};

let selectedId = null;
let selectedEdgeIndex = null;
let errorNodeId = null;
let connection = null;
let placementType = null;
let previewPoint = null;
let previewElement = null;
let pan = null;
let touchGesture = null;
let singleTouch = null;
let multiTouchActive = false;
let inertia = null;
let viewAnimation = null;
let codegenResult = null;
let codeLineElements = [];
let codeModalOpen = false;
let appMode = "standard";
let debugTrace = [];
let debugIndex = -1;
let debugNodeId = null;
let debugTimer = null;
const HISTORY_LIMIT = 100;
let undoStack = [];
let redoStack = [];
let inputResolver = null;

const MODE_META = {
  standard: { label: "💻 标准版", className: "mode-standard" },
  edu: { label: "🎓 教育版", className: "mode-edu" },
  experimental: { label: "🧪 实验版 (可能不稳定)", className: "mode-experimental" },
};

const CAPABILITIES = {
  standard: { functions: true, experimental: false, gral: true },
  edu: { functions: false, experimental: false, gral: false },
  experimental: { functions: true, experimental: true, gral: true },
};

const FUNCTION_NODE_TYPES = new Set(["func_def", "return", "call_func"]);
const EXPERIMENTAL_NODE_TYPES = new Set([
  "for_range", "break_node", "continue_node",
  "list_create", "list_set", "list_len", "list_pop", "list_sort", "list_slice",
  "dict_create", "dict_set", "dict_get", "dict_has",
  "math_advanced", "string_op", "type_convert", "assert_node",
]);
// 跨 render 保留的双击检测状态：{ id, time }。
let lastNodeClick = { id: null, time: 0 };
const nodeElements = new Map();

const SIDES = ["top", "right", "bottom", "left"];
const ROUTE_STUB = 24;
const SNAP_DISTANCE = 20;
const MIN_SCALE = 0.25;
const MAX_SCALE = 3;
const GRID_SIZE = 24;
const TOUCH_DRAG_THRESHOLD = 5;
const DOUBLE_CLICK_MS = 300;
const INERTIA_FRICTION = 0.95;
const INERTIA_STOP = 0.1;
const VIEW_ANIMATION_MS = 300;

// 画布视口：世界坐标 = 屏幕坐标经 translate + scale 变换后的坐标。
const view = { x: 0, y: 0, scale: 1 };

const svg = document.getElementById("canvas");
const canvasWrap = document.getElementById("canvas-wrap");
const nodeInspector = document.getElementById("node-inspector");
const errorBox = document.getElementById("error-box");
const outputBox = document.getElementById("output-box");
const zoomLabel = document.getElementById("zoom-reset");
const codeModal = document.getElementById("code-modal");
const codeLines = document.getElementById("code-lines");
const codeClose = document.getElementById("code-close");
const codeButton = document.getElementById("code-button");
const modeBadge = document.getElementById("mode-badge");
const inputModal = document.getElementById("input-modal");
const inputPrompt = document.getElementById("input-prompt");
const inputNodeInfo = document.getElementById("input-node");
const inputField = document.getElementById("input-field");
const inputConfirm = document.getElementById("input-confirm");
const inputCancel = document.getElementById("input-cancel");
const placementHint = document.getElementById("placement-hint");
const choiceModal = document.getElementById("choice-modal");
const choiceTitle = document.getElementById("choice-title");
const choiceOptions = document.getElementById("choice-options");
const deleteNodeButton = document.getElementById("delete-node-button");
const debugRunButton = document.getElementById("debug-run");
const debugPrevButton = document.getElementById("debug-prev");
const debugNextButton = document.getElementById("debug-next");
const debugPlayButton = document.getElementById("debug-play");
const debugStopButton = document.getElementById("debug-stop");
const debugStatus = document.getElementById("debug-status");
const debugNode = document.getElementById("debug-node");
const debugVars = document.getElementById("debug-vars");

function svgEl(tag, attributes = {}) {
  const element = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attributes)) {
    element.setAttribute(key, String(value));
  }
  return element;
}

const viewport = svgEl("g", { id: "viewport" });

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clientToSvg(clientX, clientY) {
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  return point.matrixTransform(svg.getScreenCTM().inverse());
}

function clientToWorld(clientX, clientY) {
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  return point.matrixTransform(viewport.getScreenCTM().inverse());
}

function applyView() {
  viewport.setAttribute(
    "transform",
    `translate(${view.x}, ${view.y}) scale(${view.scale})`,
  );
  canvasWrap.style.backgroundSize = `${GRID_SIZE * view.scale}px ${GRID_SIZE * view.scale}px`;
  canvasWrap.style.backgroundPosition = `${view.x}px ${view.y}px`;
  if (zoomLabel) zoomLabel.textContent = `${Math.round(view.scale * 100)}%`;
}

function cancelInertia() {
  inertia = null;
}

/**
 * 以 px/ms 速度启动平移惯性。
 * @param {number} velocityX
 * @param {number} velocityY
 * @returns {void}
 */
function startInertia(velocityX, velocityY) {
  cancelInertia();
  const vx = velocityX * 16;
  const vy = velocityY * 16;
  if (Math.hypot(vx, vy) < 0.5) return;
  inertia = { vx, vy };
  requestAnimationFrame(stepInertia);
}

function stepInertia() {
  if (!inertia) return;
  view.x += inertia.vx;
  view.y += inertia.vy;
  applyView();
  inertia.vx *= INERTIA_FRICTION;
  inertia.vy *= INERTIA_FRICTION;
  if (Math.hypot(inertia.vx, inertia.vy) < INERTIA_STOP) {
    inertia = null;
    return;
  }
  requestAnimationFrame(stepInertia);
}

function cancelViewAnimation() {
  if (viewAnimation !== null) cancelAnimationFrame(viewAnimation);
  viewAnimation = null;
}

/**
 * 用 ease-out 缓动在 duration 毫秒内过渡到目标视图。
 * @param {{x: number, y: number, scale: number}} target
 * @param {number} duration
 * @returns {void}
 */
function animateView(target, duration = VIEW_ANIMATION_MS) {
  cancelViewAnimation();
  cancelInertia();
  const from = { x: view.x, y: view.y, scale: view.scale };
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - t) ** 3;
    view.x = from.x + (target.x - from.x) * eased;
    view.y = from.y + (target.y - from.y) * eased;
    view.scale = from.scale + (target.scale - from.scale) * eased;
    applyView();
    if (t < 1) {
      viewAnimation = requestAnimationFrame(step);
    } else {
      viewAnimation = null;
    }
  };
  viewAnimation = requestAnimationFrame(step);
}

function zoomAt(factor, clientX, clientY) {
  cancelInertia();
  cancelViewAnimation();
  const world = clientToWorld(clientX, clientY);
  const screen = clientToSvg(clientX, clientY);
  const nextScale = clamp(view.scale * factor, MIN_SCALE, MAX_SCALE);
  if (nextScale === view.scale) return;
  view.scale = nextScale;
  view.x = screen.x - world.x * nextScale;
  view.y = screen.y - world.y * nextScale;
  applyView();
}

function zoomBy(factor) {
  const rect = svg.getBoundingClientRect();
  zoomAt(factor, rect.left + rect.width / 2, rect.top + rect.height / 2);
}

/**
 * 让所有节点居中并完整可见；画布为空时重置为默认视图。
 * @returns {void}
 */
function fitContent() {
  const rect = svg.getBoundingClientRect();
  if (state.nodes.length === 0) {
    animateView({ x: 0, y: 0, scale: 1 });
    return;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const node of state.nodes) {
    const size = nodeSize(node);
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + size.w);
    maxY = Math.max(maxY, node.y + size.h);
  }

  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  const contentWidth = Math.max(1, maxX - minX);
  const contentHeight = Math.max(1, maxY - minY);
  const padding = 0.1;
  const scale = clamp(
    Math.min(
      (width * (1 - padding * 2)) / contentWidth,
      (height * (1 - padding * 2)) / contentHeight,
    ),
    MIN_SCALE,
    MAX_SCALE,
  );

  animateView({
    x: width / 2 - ((minX + maxX) / 2) * scale,
    y: height / 2 - ((minY + maxY) / 2) * scale,
    scale,
  });
}

/**
 * 读取前两指的中点与距离。
 * @param {TouchEvent} event
 * @returns {{midX: number, midY: number, distance: number} | null}
 */
function touchPair(event) {
  const touches = event.touches;
  if (!touches || touches.length < 2) return null;
  const first = touches[0];
  const second = touches[1];
  return {
    midX: (first.clientX + second.clientX) / 2,
    midY: (first.clientY + second.clientY) / 2,
    distance: Math.hypot(
      second.clientX - first.clientX,
      second.clientY - first.clientY,
    ),
  };
}

/**
 * 双指手势开始：记录初始距离、缩放与世界坐标锚点。
 * @param {TouchEvent} event
 * @returns {void}
 */
function startTouchGesture(event) {
  const pair = touchPair(event);
  if (!pair) return;
  event.preventDefault();
  cancelInertia();
  cancelViewAnimation();
  touchGesture = {
    startDistance: Math.max(1, pair.distance),
    startScale: view.scale,
    anchorWorld: clientToWorld(pair.midX, pair.midY),
  };
}

/**
 * 双指手势移动：按距离比例缩放，并让锚点跟随两指中点。
 * @param {TouchEvent} event
 * @returns {void}
 */
function moveTouchGesture(event) {
  if (!touchGesture) return;
  const pair = touchPair(event);
  if (!pair) return;
  event.preventDefault();

  const screenMid = clientToSvg(pair.midX, pair.midY);
  const scale = clamp(
    touchGesture.startScale * (pair.distance / touchGesture.startDistance),
    MIN_SCALE,
    MAX_SCALE,
  );
  view.scale = scale;
  view.x = screenMid.x - touchGesture.anchorWorld.x * scale;
  view.y = screenMid.y - touchGesture.anchorWorld.y * scale;
  applyView();
}

/**
 * 单指触摸开始：记录目标与初始坐标，模式在移动超过阈值后确定。
 * @param {TouchEvent} event
 * @returns {void}
 */
function startSingleTouch(event) {
  const touch = event.touches[0];
  if (!touch) return;
  cancelInertia();
  cancelViewAnimation();

  const target = event.target;
  const group = target.closest ? target.closest("[data-node-id]") : null;
  const edgeElement = target.closest
    ? target.closest("[data-edge-index]")
    : null;
  const now = performance.now();
  singleTouch = {
    mode: "pending",
    startX: touch.clientX,
    startY: touch.clientY,
    lastX: touch.clientX,
    lastY: touch.clientY,
    lastTime: now,
    velocityX: 0,
    velocityY: 0,
    node: group ? getNode(group.getAttribute("data-node-id")) : null,
    edgeIndex: edgeElement
      ? Number(edgeElement.getAttribute("data-edge-index"))
      : null,
    panOriginX: view.x,
    panOriginY: view.y,
  };
}

/**
 * 单指移动：超过阈值后按目标切换为拖动节点、平移画布或拉连线。
 * @param {TouchEvent} event
 * @returns {void}
 */
function moveSingleTouch(event) {
  if (!singleTouch) return;
  const touch = event.touches[0];
  if (!touch) return;
  const dx = touch.clientX - singleTouch.startX;
  const dy = touch.clientY - singleTouch.startY;
  if (singleTouch.mode === "pending" && Math.hypot(dx, dy) < TOUCH_DRAG_THRESHOLD) {
    return;
  }
  event.preventDefault();

  if (singleTouch.mode === "pending") {
    if (singleTouch.node || singleTouch.edgeIndex !== null) {
      singleTouch.mode = "ignore";
    } else {
      singleTouch.mode = "pan";
      selectedId = null;
      selectedEdgeIndex = null;
      errorNodeId = null;
      render();
      svg.classList.add("panning");
    }
  }

  const now = performance.now();
  const dt = Math.max(1, now - singleTouch.lastTime);
  singleTouch.velocityX = (touch.clientX - singleTouch.lastX) / dt;
  singleTouch.velocityY = (touch.clientY - singleTouch.lastY) / dt;
  singleTouch.lastX = touch.clientX;
  singleTouch.lastY = touch.clientY;
  singleTouch.lastTime = now;

  if (singleTouch.mode === "pan") {
    view.x = singleTouch.panOriginX + dx;
    view.y = singleTouch.panOriginY + dy;
    applyView();
  }
}

/**
 * 单指结束：完成连线，或为画布平移启动惯性。
 * @param {TouchEvent} event
 * @returns {void}
 */
function endSingleTouch() {
  if (!singleTouch) return;
  const action = singleTouch;
  singleTouch = null;

  if (action.mode === "pan") {
    svg.classList.remove("panning");
    if (performance.now() - action.lastTime < 100) {
      startInertia(action.velocityX, action.velocityY);
    }
  } else if (action.mode === "pending") {
    if (action.node) {
      selectedId = action.node.id;
      selectedEdgeIndex = null;
    } else if (action.edgeIndex !== null) {
      selectedEdgeIndex = action.edgeIndex;
      selectedId = null;
    } else {
      selectedId = null;
      selectedEdgeIndex = null;
    }
    errorNodeId = null;
    render();
  }
}

function cancelSingleTouch() {
  if (!singleTouch) return;
  svg.classList.remove("panning");
  singleTouch = null;
}

/**
 * 触摸开始：双指进入捏合，单指进入拖动/平移/连线。
 * @param {TouchEvent} event
 * @returns {void}
 */
function handleTouchStart(event) {
  if (event.touches.length >= 2) {
    cancelSingleTouch();
    multiTouchActive = true;
    startTouchGesture(event);
    return;
  }
  if (event.touches.length === 1 && !multiTouchActive) {
    startSingleTouch(event);
  }
}

/**
 * 触摸移动：双指优先，单指仅在双指手势完全结束后生效。
 * @param {TouchEvent} event
 * @returns {void}
 */
function handleTouchMove(event) {
  if (event.touches.length >= 2) {
    if (!touchGesture) {
      cancelSingleTouch();
      multiTouchActive = true;
      startTouchGesture(event);
    }
    moveTouchGesture(event);
    return;
  }
  if (touchGesture) return;
  if (singleTouch) moveSingleTouch(event);
}

/**
 * 触摸结束：全部手指抬起后复位，残留单指不继续触发操作。
 * @param {TouchEvent} event
 * @returns {void}
 */
function handleTouchEnd(event) {
  if (event.touches.length === 0) {
    if (singleTouch) endSingleTouch();
    touchGesture = null;
    multiTouchActive = false;
    return;
  }
  if (event.touches.length >= 2) {
    touchGesture = null;
    startTouchGesture(event);
  }
}

function handleTouchCancel() {
  cancelSingleTouch();
  touchGesture = null;
  multiTouchActive = false;
}

function startPan(event) {
  cancelInertia();
  cancelViewAnimation();
  pan = {
    startX: event.clientX,
    startY: event.clientY,
    originX: view.x,
    originY: view.y,
    lastX: event.clientX,
    lastY: event.clientY,
    lastTime: performance.now(),
    velocityX: 0,
    velocityY: 0,
  };
  svg.classList.add("panning");
}

/**
 * 结束鼠标平移，可选地按最后速度启动惯性。
 * @param {boolean} applyInertia
 * @returns {void}
 */
function stopPan(applyInertia = false) {
  if (pan && applyInertia && performance.now() - pan.lastTime < 100) {
    startInertia(pan.velocityX, pan.velocityY);
  }
  pan = null;
  svg.classList.remove("panning");
}

function getNode(nodeId) {
  return state.nodes.find((node) => node.id === nodeId) || null;
}

function nextNodeId() {
  let index = 1;
  while (getNode(`n${index}`)) index += 1;
  return `n${index}`;
}

function nodeSize(node) {
  if (node.type === "start" || node.type === "end") return { w: 120, h: 48 };
  if (node.type === "if") return { w: 150, h: 96 };
  if (node.type === "loop") return { w: 160, h: 68 };
  return { w: 150, h: 64 };
}

function nodeCenter(node) {
  const size = nodeSize(node);
  return { x: node.x + size.w / 2, y: node.y + size.h / 2 };
}

/** 返回节点某条边框的中心锚点。 */
function borderAnchor(node, side) {
  const size = nodeSize(node);
  if (side === "top") return { x: node.x + size.w / 2, y: node.y };
  if (side === "bottom") return { x: node.x + size.w / 2, y: node.y + size.h };
  if (side === "left") return { x: node.x, y: node.y + size.h / 2 };
  return { x: node.x + size.w, y: node.y + size.h / 2 };
}

/** 判断某条边是否为水平方向。 */
function isHorizontalSide(side) {
  return side === "left" || side === "right";
}

/** 沿边框法线方向偏移一个点。 */
function offsetPoint(point, side, distance) {
  if (side === "top") return { x: point.x, y: point.y - distance };
  if (side === "bottom") return { x: point.x, y: point.y + distance };
  if (side === "left") return { x: point.x - distance, y: point.y };
  return { x: point.x + distance, y: point.y };
}

/** 去掉重复点与共线中间点。 */
function simplifyPath(points) {
  const result = [];
  for (const point of points) {
    const last = result[result.length - 1];
    if (last && Math.abs(last.x - point.x) < 0.5 && Math.abs(last.y - point.y) < 0.5) {
      continue;
    }
    result.push(point);
  }
  for (let index = result.length - 2; index > 0; index -= 1) {
    const before = result[index - 1];
    const current = result[index];
    const after = result[index + 1];
    const vertical =
      Math.abs(before.x - current.x) < 0.5 && Math.abs(current.x - after.x) < 0.5;
    const horizontal =
      Math.abs(before.y - current.y) < 0.5 && Math.abs(current.y - after.y) < 0.5;
    if (vertical || horizontal) result.splice(index, 1);
  }
  return result;
}

/**
 * 生成正交折线：先用 stub 离开/进入边框，再在中间用水平或垂直线连接。
 * 覆盖同向、反向、横纵混合等情况。
 */
function orthogonalRoute(start, startSide, end, endSide) {
  const s = offsetPoint(start, startSide, ROUTE_STUB);
  const e = offsetPoint(end, endSide, ROUTE_STUB);
  const points = [start, s];
  const startHorizontal = isHorizontalSide(startSide);
  const endHorizontal = isHorizontalSide(endSide);

  if (startHorizontal && endHorizontal) {
    let midX;
    if (startSide === "right" && endSide === "left") {
      midX = e.x >= s.x ? (s.x + e.x) / 2 : Math.max(s.x, e.x) + ROUTE_STUB;
    } else if (startSide === "left" && endSide === "right") {
      midX = e.x <= s.x ? (s.x + e.x) / 2 : Math.min(s.x, e.x) - ROUTE_STUB;
    } else if (startSide === "right" && endSide === "right") {
      midX = Math.max(s.x, e.x) + ROUTE_STUB;
    } else if (startSide === "left" && endSide === "left") {
      midX = Math.min(s.x, e.x) - ROUTE_STUB;
    } else {
      midX = (s.x + e.x) / 2;
    }
    if (Math.abs(s.y - e.y) > 0.5) {
      points.push({ x: midX, y: s.y }, { x: midX, y: e.y });
    }
  } else if (!startHorizontal && !endHorizontal) {
    let midY;
    if (startSide === "bottom" && endSide === "top") {
      midY = e.y >= s.y ? (s.y + e.y) / 2 : Math.max(s.y, e.y) + ROUTE_STUB;
    } else if (startSide === "top" && endSide === "bottom") {
      midY = e.y <= s.y ? (s.y + e.y) / 2 : Math.min(s.y, e.y) - ROUTE_STUB;
    } else if (startSide === "bottom" && endSide === "bottom") {
      midY = Math.max(s.y, e.y) + ROUTE_STUB;
    } else if (startSide === "top" && endSide === "top") {
      midY = Math.min(s.y, e.y) - ROUTE_STUB;
    } else {
      midY = (s.y + e.y) / 2;
    }
    if (Math.abs(s.x - e.x) > 0.5) {
      points.push({ x: s.x, y: midY }, { x: e.x, y: midY });
    }
  } else if (startHorizontal) {
    const forward = startSide === "right" ? e.x >= s.x : e.x <= s.x;
    if (forward) {
      points.push({ x: e.x, y: s.y });
    } else {
      const outerX =
        startSide === "right"
          ? Math.max(s.x, e.x) + ROUTE_STUB
          : Math.min(s.x, e.x) - ROUTE_STUB;
      points.push({ x: outerX, y: s.y }, { x: outerX, y: e.y });
    }
  } else {
    const forward = startSide === "bottom" ? e.y >= s.y : e.y <= s.y;
    if (forward) {
      points.push({ x: s.x, y: e.y });
    } else {
      const outerY =
        startSide === "bottom"
          ? Math.max(s.y, e.y) + ROUTE_STUB
          : Math.min(s.y, e.y) - ROUTE_STUB;
      points.push({ x: s.x, y: outerY }, { x: e.x, y: outerY });
    }
  }

  points.push(e, end);
  return simplifyPath(points);
}

/** 把点序列转成 SVG path 的 d 属性。 */
function pathD(points) {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x} ${point.y}`)
    .join(" ");
}

/** 返回折线路径的中点，用于放置边标签。 */
function pathMidpoint(points) {
  let total = 0;
  for (let index = 1; index < points.length; index += 1) {
    total += Math.hypot(
      points[index].x - points[index - 1].x,
      points[index].y - points[index - 1].y,
    );
  }
  let remaining = total / 2;
  for (let index = 1; index < points.length; index += 1) {
    const before = points[index - 1];
    const after = points[index];
    const length = Math.hypot(after.x - before.x, after.y - before.y);
    if (remaining <= length && length > 0) {
      const ratio = remaining / length;
      return {
        x: before.x + (after.x - before.x) * ratio,
        y: before.y + (after.y - before.y) * ratio,
      };
    }
    remaining -= length;
  }
  return points[0];
}

/** 判断点是否落在节点边框阈值内，返回最近的边。 */
function borderSideAt(node, point, threshold = 5) {
  const size = nodeSize(node);
  const left = node.x;
  const right = node.x + size.w;
  const top = node.y;
  const bottom = node.y + size.h;
  if (
    point.x < left - threshold ||
    point.x > right + threshold ||
    point.y < top - threshold ||
    point.y > bottom + threshold
  ) {
    return null;
  }
  const candidates = [
    ["top", Math.abs(point.y - top)],
    ["bottom", Math.abs(point.y - bottom)],
    ["left", Math.abs(point.x - left)],
    ["right", Math.abs(point.x - right)],
  ].filter((entry) => entry[1] <= threshold);
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a[1] - b[1]);
  return candidates[0][0];
}

/** 根据两节点相对位置选择出边与入边。 */
function chooseSides(source, target) {
  const from = nodeCenter(source);
  const to = nodeCenter(target);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0 ? ["right", "left"] : ["left", "right"];
  }
  return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
}

/** 磁吸开关是否启用。 */
function snapEnabled() {
  const toggle = document.getElementById("snapToggle");
  return !toggle || toggle.checked;
}

/** 查找阈值内最近的节点边框锚点。 */
function findSnap(point, excludeId) {
  if (!snapEnabled()) return null;
  let best = null;
  for (const node of state.nodes) {
    if (node.id === excludeId) continue;
    for (const side of SIDES) {
      const anchor = borderAnchor(node, side);
      const distance = Math.hypot(anchor.x - point.x, anchor.y - point.y);
      if (distance <= SNAP_DISTANCE && (!best || distance < best.distance)) {
        best = { nodeId: node.id, side, point: anchor, distance };
      }
    }
  }
  return best;
}

/** 高亮磁吸目标节点。 */
function setSnapHighlight(nodeId) {
  for (const [id, element] of nodeElements) {
    element.classList.toggle("highlight", id === nodeId);
  }
}

function truncate(text, maxLength) {
  const value = String(text);
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value;
}

function nodeSummary(node) {
  const text = (value) =>
    value === undefined || value === null ? "" : String(value);
  let summary = "";
  if (node.type === "assign") {
    summary = `${text(node.var)} = ${text(node.expr)}`;
  } else if (node.type === "print") {
    summary = text(node.expr);
  } else if (node.type === "if" || node.type === "loop") {
    summary = text(node.cond);
  } else if (node.type === "call") {
    summary = `${text(node.func)}(${(node.args || []).join(", ")})`;
  } else if (node.type === "comment") {
    summary = text(node.text);
  } else if (node.type === "input") {
    summary = `${text(node.var)} = input("${text(node.prompt)}")`;
  } else if (node.type === "math") {
    summary = `${text(node.var)} = ${text(node.left)} ${text(node.op)} ${text(node.right)}`;
  } else if (node.type === "list_append") {
    summary = `${text(node.list_name)}.append(${text(node.value)})`;
  } else if (node.type === "list_get") {
    summary = `${text(node.var)} = ${text(node.list_name)}[${text(node.index)}]`;
  } else if (node.type === "func_def") {
    summary = `def ${text(node.name)}(${(node.params || []).join(", ")})`;
  } else if (node.type === "return") {
    summary = node.expr ? `return ${text(node.expr)}` : "return";
  } else if (node.type === "call_func") {
    const call = `${text(node.func)}(${(node.args || []).join(", ")})`;
    summary = node.var ? `${text(node.var)} = ${call}` : call;
  } else if (node.type === "for_range") {
    summary = `for ${text(node.var)} in range(...)`;
  } else if (node.type === "break_node") {
    summary = "break";
  } else if (node.type === "continue_node") {
    summary = "continue";
  } else if (node.type === "list_create") {
    summary = `${text(node.var)} = [${(node.items || []).join(", ")}]`;
  } else if (node.type === "list_set") {
    summary = `${text(node.list_name)}[${text(node.index)}] = ${text(node.expr)}`;
  } else if (node.type === "list_len") {
    summary = `${text(node.var)} = len(${text(node.list_name)})`;
  } else if (node.type === "list_pop") {
    summary = `${text(node.var) ? `${text(node.var)} = ` : ""}${text(node.list_name)}.pop()`;
  } else if (node.type === "list_sort") {
    summary = `${text(node.list_name)}.sort()`;
  } else if (node.type === "list_slice") {
    summary = `${text(node.var)} = ${text(node.list_name)}[...]`;
  } else if (node.type === "dict_create") {
    summary = `${text(node.var)} = {${(node.entries || []).length} 项}`;
  } else if (node.type === "dict_set") {
    summary = `${text(node.dict_name)}[${text(node.key_expr)}] = ${text(node.value_expr)}`;
  } else if (node.type === "dict_get") {
    summary = `${text(node.var)} = ${text(node.dict_name)}[${text(node.key_expr)}]`;
  } else if (node.type === "dict_has") {
    summary = `${text(node.var)} = ${text(node.key_expr)} in ${text(node.dict_name)}`;
  } else if (node.type === "math_advanced") {
    summary = `${text(node.var)} = ${text(node.op)}(${(node.operands || []).join(", ")})`;
  } else if (node.type === "string_op") {
    summary = `${text(node.var)} = ${text(node.op)}(${text(node.left)})`;
  } else if (node.type === "type_convert") {
    summary = `${text(node.var)} = ${text(node.target)}(${text(node.expr)})`;
  } else if (node.type === "assert_node") {
    summary = `assert ${text(node.cond)}`;
  }
  return truncate(summary, 18);
}

/** 在指定世界坐标插入节点。 */
function insertNode(type, x, y) {
  pushHistory();
  const defaults = DEFAULT_FIELDS[type] || {};
  const node = {
    id: nextNodeId(),
    type,
    x: Math.max(0, x),
    y: Math.max(0, y),
    ...defaults,
  };
  if (Array.isArray(node.args)) node.args = [...node.args];
  state.nodes.push(node);
  selectedId = node.id;
  selectedEdgeIndex = null;
  errorNodeId = null;
  render();
  return node;
}

function addNode(type) {
  const defaults = DEFAULT_FIELDS[type] || {};
  const rect = svg.getBoundingClientRect();
  const center = clientToWorld(
    rect.left + rect.width / 2,
    rect.top + rect.height / 2,
  );
  return insertNode(
    type,
    center.x - 75 + (state.nodes.length % 6) * 16,
    center.y - 32 + (state.nodes.length % 5) * 16,
  );
}

function removePreview() {
  if (previewElement) previewElement.remove();
  previewElement = null;
}

/** 进入“先选类型、再点画布放置”模式。 */
function startPlacement(type) {
  if (!NODE_TYPES[type]) return;
  placementType = type;
  previewPoint = null;
  removePreview();
  if (connection) cancelConnection();
  placementHint.hidden = false;
  placementHint.textContent = `请点击画布放置：${
    NODE_TYPES[type].label
  }，Esc 取消`;
  svg.style.cursor = "copy";
}

function cancelPlacement() {
  placementType = null;
  previewPoint = null;
  removePreview();
  placementHint.hidden = true;
  placementHint.textContent = "";
  svg.style.cursor = "";
}

function updatePreview(point) {
  if (!placementType) return;
  previewPoint = point;
  if (!previewElement) {
    const size = nodeSize({ type: placementType });
    previewElement = svgEl("g", {
      class: "node preview",
      "pointer-events": "none",
    });
    previewElement.appendChild(
      svgEl("rect", {
        class: "shape",
        x: 0,
        y: 0,
        width: size.w,
        height: size.h,
        rx: 10,
      }),
    );
    const label = svgEl("text", {
      class: "node-type",
      x: size.w / 2,
      y: size.h / 2 + 4,
      "text-anchor": "middle",
    });
    label.textContent = NODE_TYPES[placementType].label;
    previewElement.appendChild(label);
    viewport.appendChild(previewElement);
  }
  previewElement.setAttribute(
    "transform",
    `translate(${point.x}, ${point.y})`,
  );
}

function placeAt(point) {
  if (!placementType) return;
  const type = placementType;
  const size = nodeSize({ type });
  cancelPlacement();
  insertNode(type, point.x - size.w / 2, point.y - size.h / 2);
}

/** 删除指定节点及与其相连的所有边。 */
function deleteNode(nodeId) {
  const index = state.nodes.findIndex((node) => node.id === nodeId);
  if (index < 0) return;
  pushHistory();
  state.nodes.splice(index, 1);
  state.edges = state.edges.filter(
    (edge) => edge.from !== nodeId && edge.to !== nodeId,
  );
  if (selectedId === nodeId) selectedId = null;
  if (errorNodeId === nodeId) errorNodeId = null;
  selectedEdgeIndex = null;
  lastNodeClick = { id: null, time: 0 };
  render();
}

/** 删除指定下标的连接线。 */
function deleteEdge(index) {
  if (!Number.isInteger(index) || index < 0 || index >= state.edges.length) {
    return;
  }
  pushHistory();
  state.edges.splice(index, 1);
  selectedEdgeIndex = null;
  render();
}

/** 创建一条带显式标签的连接线，失败时返回 false。 */
function addEdge(fromId, toId, label) {
  if (fromId === toId) {
    showError("不能连接节点自身。");
    return false;
  }
  const from = getNode(fromId);
  if (!from) return false;

  if (from.type === "if" && !["true", "false"].includes(label)) {
    showError("if 节点的连接线必须指定 true 或 false。");
    return false;
  }
  if (from.type === "loop" && !["body", "exit"].includes(label)) {
    showError("loop 节点的连接线必须指定 body 或 exit。");
    return false;
  }

  const duplicate = state.edges.some(
    (edge) =>
      edge.from === fromId && edge.to === toId && edge.label === label,
  );
  if (duplicate) {
    showError("这条连接线已存在。");
    return false;
  }
  if (
    from.type !== "if" &&
    from.type !== "loop" &&
    state.edges.some((edge) => edge.from === fromId)
  ) {
    showError(
      `${NODE_TYPES[from.type] ? NODE_TYPES[from.type].label : from.type} 节点只能有一条出边。`,
    );
    return false;
  }

  pushHistory();
  const edge = { from: fromId, to: toId };
  if (label) edge.label = label;
  state.edges.push(edge);
  selectedEdgeIndex = state.edges.length - 1;
  selectedId = null;
  render();
  return true;
}

function appendArrowMarker() {
  const defs = svgEl("defs");
  const marker = svgEl("marker", {
    id: "arrow",
    viewBox: "0 0 10 10",
    refX: 9,
    refY: 5,
    markerWidth: 6,
    markerHeight: 6,
    orient: "auto-start-reverse",
  });
  marker.appendChild(svgEl("path", { d: "M 0 0 L 10 5 L 0 10 z", class: "arrow-head" }));
  defs.appendChild(marker);
  svg.appendChild(defs);
}

function drawEdge(edge, index) {
  const source = getNode(edge.from);
  const target = getNode(edge.to);
  if (!source || !target) return;

  const [fromSide, toSide] = chooseSides(source, target);
  const points = orthogonalRoute(
    borderAnchor(source, fromSide),
    fromSide,
    borderAnchor(target, toSide),
    toSide,
  );
  const d = pathD(points);
  viewport.appendChild(
    svgEl("path", {
      d,
      class: index === selectedEdgeIndex ? "edge selected" : "edge",
      "data-edge-index": index,
    }),
  );
  viewport.appendChild(
    svgEl("path", {
      d,
      class: "edge-hit",
      "data-edge-index": index,
    }),
  );

  if (edge.label) {
    const middle = pathMidpoint(points);
    const label = svgEl("text", {
      x: middle.x,
      y: middle.y - 4,
      class: "edge-label",
      "text-anchor": "middle",
    });
    label.textContent = edge.label;
    viewport.appendChild(label);
  }
}

function drawNode(node) {
  const size = nodeSize(node);
  const classes = ["node"];
  if (node.id === selectedId) classes.push("selected");
  if (node.id === errorNodeId) classes.push("error");
  if (node.id === debugNodeId) classes.push("debug-current");
  if (EXPERIMENTAL_NODE_TYPES.has(node.type)) classes.push("experimental");
  if (FUNCTION_NODE_TYPES.has(node.type)) classes.push("function-node");

  const group = svgEl("g", {
    class: classes.join(" "),
    "data-node-id": node.id,
    transform: `translate(${node.x}, ${node.y})`,
  });

  if (node.type === "if") {
    group.appendChild(
      svgEl("polygon", {
        class: "shape",
        points: `${size.w / 2},0 ${size.w},${size.h / 2} ${size.w / 2},${size.h} 0,${size.h / 2}`,
      }),
    );
  } else {
    const radius = node.type === "start" || node.type === "end" ? 24 : 10;
    group.appendChild(
      svgEl("rect", {
        class: "shape",
        x: 0,
        y: 0,
        width: size.w,
        height: size.h,
        rx: radius,
      }),
    );
  }

  const idText = svgEl("text", {
    class: "node-id",
    x: size.w / 2,
    y: size.h / 2 - 6,
    "text-anchor": "middle",
  });
  idText.textContent = node.id;
  group.appendChild(idText);

  const typeText = svgEl("text", {
    class: "node-type",
    x: size.w / 2,
    y: size.h / 2 + 12,
    "text-anchor": "middle",
  });
  const typeLabel = NODE_TYPES[node.type] ? NODE_TYPES[node.type].label : node.type;
  typeText.textContent = EXPERIMENTAL_NODE_TYPES.has(node.type)
    ? `${typeLabel} · 实验`
    : typeLabel;
  group.appendChild(typeText);

  const summary = nodeSummary(node);
  if (summary) {
    const summaryText = svgEl("text", {
      class: "node-summary",
      x: size.w / 2,
      y: size.h / 2 + 26,
      "text-anchor": "middle",
    });
    summaryText.textContent = summary;
    group.appendChild(summaryText);
  }

  viewport.appendChild(group);
  nodeElements.set(node.id, group);
}

function renderCanvas() {
  viewport.replaceChildren();
  nodeElements.clear();
  previewElement = null;
  state.edges.forEach((edge, index) => drawEdge(edge, index));
  for (const node of state.nodes) drawNode(node);
}

function render() {
  renderCanvas();
  updateInspector();
  updateCodeHighlight();
}

/** 深拷贝当前流程文档，供撤销/重做使用。 */
function snapshotDocument() {
  return JSON.parse(
    JSON.stringify({
      nodes: state.nodes,
      edges: state.edges,
      selectedId,
      selectedEdgeIndex,
    }),
  );
}

function updateHistoryButtons() {
  const undoButton = document.getElementById("undo-button");
  const redoButton = document.getElementById("redo-button");
  if (undoButton) undoButton.disabled = undoStack.length === 0;
  if (redoButton) redoButton.disabled = redoStack.length === 0;
}

function recordSnapshot(snapshot) {
  if (!snapshot) return;
  undoStack.push(snapshot);
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack = [];
  updateHistoryButtons();
}

function pushHistory() {
  recordSnapshot(snapshotDocument());
}

function restoreSnapshot(snapshot) {
  state.nodes = snapshot.nodes;
  state.edges = snapshot.edges;
  selectedId =
    snapshot.selectedId && getNode(snapshot.selectedId)
      ? snapshot.selectedId
      : null;
  selectedEdgeIndex =
    Number.isInteger(snapshot.selectedEdgeIndex) &&
    snapshot.selectedEdgeIndex >= 0 &&
    snapshot.selectedEdgeIndex < state.edges.length
      ? snapshot.selectedEdgeIndex
      : null;
  errorNodeId = null;
  if (codeModalOpen) closeCodeModal();
  render();
}

function undo() {
  if (undoStack.length === 0) return;
  redoStack.push(snapshotDocument());
  if (redoStack.length > HISTORY_LIMIT) redoStack.shift();
  restoreSnapshot(undoStack.pop());
  updateHistoryButtons();
}

function redo() {
  if (redoStack.length === 0) return;
  undoStack.push(snapshotDocument());
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  restoreSnapshot(redoStack.pop());
  updateHistoryButtons();
}

function renderEdgeInspector(edge, index) {
  const source = getNode(edge.from);
  const title = document.createElement("div");
  title.className = "inspector-title";
  title.textContent = `连接线 ${edge.from} → ${edge.to}`;
  nodeInspector.appendChild(title);

  const row = document.createElement("div");
  row.className = "prop-row";
  const keyElement = document.createElement("span");
  keyElement.className = "prop-key";
  keyElement.textContent = "label";

  if (source && (source.type === "if" || source.type === "loop")) {
    const select = document.createElement("select");
    select.className = "prop-value prop-input";
    const options = source.type === "if" ? ["true", "false"] : ["body", "exit"];
    for (const option of options) {
      const item = document.createElement("option");
      item.value = option;
      item.textContent = option;
      item.selected = (edge.label || "") === option;
      select.appendChild(item);
    }
    select.addEventListener("change", () => {
      if (
        state.edges.some(
          (other, otherIndex) =>
            otherIndex !== index &&
            other.from === edge.from &&
            other.label === select.value,
        )
      ) {
        showError("该分支标签已存在。");
        select.value = edge.label || options[0];
        return;
      }
      recordSnapshot(snapshotDocument());
      edge.label = select.value;
      render();
    });
    row.append(keyElement, select);
  } else {
    const valueElement = document.createElement("span");
    valueElement.className = "prop-value";
    valueElement.textContent = edge.label || "（无）";
    row.append(keyElement, valueElement);
  }
  nodeInspector.appendChild(row);

  const deleteButton = document.createElement("button");
  deleteButton.className = "danger";
  deleteButton.textContent = "删除选中连接线";
  deleteButton.addEventListener("click", () => deleteEdge(index));
  nodeInspector.appendChild(deleteButton);
}

function updateInspector() {
  nodeInspector.innerHTML = "";
  const edge =
    selectedEdgeIndex !== null ? state.edges[selectedEdgeIndex] : null;
  if (edge) {
    nodeInspector.className = "";
    deleteNodeButton.hidden = true;
    renderEdgeInspector(edge, selectedEdgeIndex);
    return;
  }

  const node = getNode(selectedId);
  deleteNodeButton.hidden = !node;
  if (!node) {
    nodeInspector.className = "muted";
    nodeInspector.textContent = "未选中节点";
    return;
  }

  nodeInspector.className = "";
  const title = document.createElement("div");
  title.className = "inspector-title";
  title.textContent = `${node.id} · ${NODE_TYPES[node.type] ? NODE_TYPES[node.type].label : node.type}`;
  nodeInspector.appendChild(title);

  const rows = [
    ["x", Math.round(node.x)],
    ["y", Math.round(node.y)],
  ];
  for (const field of NODE_TYPES[node.type] ? NODE_TYPES[node.type].fields : []) {
    const value = node[field];
    rows.push([field, Array.isArray(value) ? value.join(", ") : value]);
  }

  for (const [key, value] of rows) {
    const row = document.createElement("div");
    row.className = "prop-row";
    const keyElement = document.createElement("span");
    keyElement.className = "prop-key";
    keyElement.textContent = key;

    if (key === "x" || key === "y") {
      const valueElement = document.createElement("span");
      valueElement.className = "prop-value";
      valueElement.textContent = String(value);
      row.append(keyElement, valueElement);
    } else if (key === "entries") {
      const area = document.createElement("textarea");
      area.className = "prop-value prop-input";
      area.rows = 4;
      area.value = JSON.stringify(node.entries || [], null, 2);
      area.addEventListener("input", () => {
        try {
          const parsed = JSON.parse(area.value);
          if (!Array.isArray(parsed)) throw new Error("entries 必须是数组");
          node.entries = parsed;
          area.classList.remove("invalid");
          errorNodeId = null;
          renderCanvas();
        } catch {
          area.classList.add("invalid");
        }
      });
      row.append(keyElement, area);
    } else {
      const valueElement = document.createElement("input");
      valueElement.className = "prop-value prop-input";
      valueElement.value = Array.isArray(node[key])
        ? node[key].join(", ")
        : value === undefined || value === null
          ? ""
          : String(value);
      let editSnapshot = null;
      valueElement.addEventListener("focus", () => {
        editSnapshot = snapshotDocument();
      });
      valueElement.addEventListener("change", () => {
        if (!editSnapshot) return;
        recordSnapshot(editSnapshot);
        editSnapshot = null;
      });
      valueElement.addEventListener("blur", () => {
        editSnapshot = null;
      });
      valueElement.addEventListener("input", () => {
        if (typeof node[key] === "boolean") {
          node[key] = valueElement.value.trim().toLowerCase() === "true";
        } else if (Array.isArray(node[key])) {
          node[key] = valueElement.value
            .split(",")
            .map((item) => item.trim())
            .filter(Boolean);
        } else {
          node[key] = valueElement.value;
        }
        errorNodeId = null;
        renderCanvas();
      });
      row.append(keyElement, valueElement);
    }
    nodeInspector.appendChild(row);
  }

  const hint = document.createElement("p");
  hint.className = "hint";
  hint.textContent = "可直接编辑；双击节点会把焦点移到此处。";
  nodeInspector.appendChild(hint);
}

function focusInspector() {
  const input = nodeInspector.querySelector("input");
  if (!input) return;
  input.focus();
  if (typeof input.select === "function") input.select();
}

function svgPoint(event) {
  return clientToWorld(event.clientX, event.clientY);
}

function startConnection(nodeId, side) {
  const node = getNode(nodeId);
  if (!node) return;
  const start = borderAnchor(node, side);
  const temp = svgEl("path", {
    class: "temp-edge",
    d: `M ${start.x} ${start.y}`,
  });
  viewport.appendChild(temp);
  connection = { from: nodeId, fromSide: side, start, temp, targetId: null };
}

/** 未吸附时，根据鼠标相对起点方向推测入边方向。 */
function guessEndSide(point, start) {
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? "left" : "right";
  return dy >= 0 ? "top" : "bottom";
}

/** 更新临时连线的正交路径与磁吸高亮。 */
function updateConnection(point) {
  if (!connection) return;
  const snap = findSnap(point, connection.from);
  const end = snap ? snap.point : point;
  const endSide = snap ? snap.side : guessEndSide(point, connection.start);
  const points = orthogonalRoute(
    connection.start,
    connection.fromSide,
    end,
    endSide,
  );
  connection.temp.setAttribute("d", pathD(points));
  connection.targetId = snap ? snap.nodeId : null;
  setSnapHighlight(snap ? snap.nodeId : null);
}

function cancelConnection() {
  if (!connection) return;
  connection.temp.remove();
  setSnapHighlight(null);
  svg.style.cursor = "";
  connection = null;
}

/** 显示一个简单选项弹窗，返回选项或 null。 */
function chooseOption(title, options) {
  return new Promise((resolve) => {
    choiceTitle.textContent = title;
    choiceOptions.replaceChildren();
    const finish = (value) => {
      choiceModal.hidden = true;
      resolve(value);
    };
    for (const option of options) {
      const button = document.createElement("button");
      button.textContent = option;
      button.addEventListener("click", () => finish(option));
      choiceOptions.appendChild(button);
    }
    const cancel = document.createElement("button");
    cancel.textContent = "取消";
    cancel.className = "danger";
    cancel.addEventListener("click", () => finish(null));
    choiceOptions.appendChild(cancel);
    choiceModal.hidden = false;
  });
}

/** 点击目标节点后完成连线；if 节点要求选择 true/false。 */
async function completeConnection(targetNode) {
  if (!connection) return;
  const fromId = connection.from;
  const source = getNode(fromId);
  if (!source) {
    cancelConnection();
    return;
  }
  if (targetNode.id === fromId) {
    showError("不能连接节点自身。");
    return;
  }

  const used = new Set(
    state.edges
      .filter((edge) => edge.from === fromId)
      .map((edge) => edge.label)
      .filter(Boolean),
  );

  let label;
  if (source.type === "if") {
    const options = ["true", "false"].filter((option) => !used.has(option));
    if (options.length === 0) {
      showError("if 节点的 true/false 分支都已存在。");
      cancelConnection();
      return;
    }
    label = await chooseOption("选择分支标签", options);
    if (!label) {
      cancelConnection();
      return;
    }
  } else if (source.type === "loop") {
    label = !used.has("body") ? "body" : !used.has("exit") ? "exit" : null;
    if (!label) {
      showError("loop 节点的 body/exit 分支都已存在。");
      cancelConnection();
      return;
    }
  }

  cancelConnection();
  addEdge(fromId, targetNode.id, label);
}

function serializeFlow() {
  return JSON.parse(JSON.stringify(state));
}

/** 把后端 source_map（行号 -> 节点）转成节点 -> 行号集合。 */
function buildCodegenModel(data) {
  const nodeLines = new Map();
  for (const [line, nodeId] of Object.entries(data.source_map || {})) {
    const lineNumber = Number(line);
    if (!Number.isFinite(lineNumber)) continue;
    if (!nodeLines.has(nodeId)) nodeLines.set(nodeId, new Set());
    nodeLines.get(nodeId).add(lineNumber);
  }
  return { code: data.code || "", nodeLines };
}

/** 渲染带行号的只读代码。 */
function renderCodeLines(code) {
  codeLines.replaceChildren();
  codeLineElements = [];
  const lines = code.split("\n");
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  if (lines.length === 0) lines.push("");

  lines.forEach((text, index) => {
    const row = document.createElement("span");
    row.className = "code-line";
    row.dataset.line = String(index + 1);

    const number = document.createElement("span");
    number.className = "code-line-number";
    number.textContent = String(index + 1);

    const content = document.createElement("span");
    content.className = "code-line-text";
    content.textContent = text || " ";

    row.append(number, content);
    codeLines.appendChild(row);
    codeLineElements.push(row);
  });
}

/** 根据当前选中节点高亮对应代码行。 */
function updateCodeHighlight() {
  if (!codeModalOpen) return;
  let lines = null;
  if (debugTrace.length && debugIndex >= 0) {
    lines = new Set([debugTrace[debugIndex].python_line]);
  } else if (codegenResult && selectedId) {
    lines = codegenResult.nodeLines.get(selectedId) || null;
  }
  for (const element of codeLineElements) {
    const lineNumber = Number(element.dataset.line);
    element.classList.toggle(
      "highlight-line",
      Boolean(lines && lines.has(lineNumber)),
    );
  }
  if (!lines || lines.size === 0) return;
  const firstElement = codeLineElements[Math.min(...lines) - 1];
  if (firstElement && typeof firstElement.scrollIntoView === "function") {
    firstElement.scrollIntoView({ block: "nearest" });
  }
}

/** 打开代码预览弹窗并从后端获取 code + source_map。 */
async function openCodeModal() {
  codeModal.hidden = false;
  codeModalOpen = true;
  codegenResult = null;
  codeLineElements = [];
  codeLines.textContent = "生成中…";

  try {
    const payload = serializeFlow();
    console.log("[CSGL] 请求生成代码 /api/codegen", {
      nodes: payload.nodes.length,
      edges: payload.edges.length,
    });
    const response = await apiFetch("/api/codegen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!codeModalOpen) return;

    const text = await response.text();
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`响应不是合法 JSON（HTTP ${response.status}）`);
    }
    if (!response.ok || !data.success) {
      throw new Error(data.error || `请求失败（HTTP ${response.status}）`);
    }

    codegenResult = buildCodegenModel(data);
    renderCodeLines(codegenResult.code);
    updateCodeHighlight();
  } catch (error) {
    console.error("[CSGL] 获取生成代码失败", error);
    if (codeModalOpen) codeLines.textContent = `获取失败：${error.message}`;
  }
}

/** 关闭代码预览并清除高亮。 */
function closeCodeModal() {
  codeModal.hidden = true;
  codeModalOpen = false;
  codegenResult = null;
  for (const element of codeLineElements) {
    element.classList.remove("highlight-line");
  }
}

function showError(message) {
  errorBox.hidden = false;
  errorBox.textContent = message;
}

const sidecar = {
  port: null,
  token: null,
  init: null,
};

function isTauriRuntime() {
  return Boolean(window.__TAURI__);
}

function tauriInvoke() {
  const api = window.__TAURI__;
  return api && (api.core ? api.core.invoke : api.invoke);
}

/** 归一化发行模式，未知值回退 standard。 */
function normalizeMode(value) {
  const mode = String(value || "").trim().toLowerCase();
  if (mode === "standard" || mode === "edu" || mode === "experimental") {
    return mode;
  }
  if (mode) console.warn("[CSGL] 未知发行模式，回退 standard", value);
  return "standard";
}

/** 按当前发行模式更新徽章与高级节点可见性。 */
function applyMode() {
  const meta = MODE_META[appMode] || MODE_META.standard;
  modeBadge.hidden = false;
  modeBadge.textContent = meta.label;
  modeBadge.className = `mode-badge ${meta.className}`;
  document.body.dataset.mode = appMode;
  const capabilities = CAPABILITIES[appMode] || CAPABILITIES.standard;
  for (const button of document.querySelectorAll("[data-requires]")) {
    const requirement = button.getAttribute("data-requires");
    const allowed =
      requirement === "function"
        ? capabilities.functions
        : requirement === "experimental"
          ? capabilities.experimental
          : requirement === "gral"
            ? capabilities.gral
            : true;
    button.hidden = !allowed;
  }
}

/** 从 Tauri 读取发行模式；失败时回退标准版。 */
async function initMode() {
  if (isTauriRuntime()) {
    const invoke = tauriInvoke();
    if (invoke) {
      try {
        appMode = normalizeMode(await invoke("current_mode"));
      } catch (error) {
        console.warn("[CSGL] 获取发行模式失败，使用标准版", error);
      }
    }
  }
  applyMode();
}

function initSidecar() {
  if (sidecar.init) return sidecar.init;
  sidecar.init = (async () => {
    if (!isTauriRuntime()) {
      console.info("[CSGL] Web 模式：使用同源 /api/run");
      return;
    }
    const api = window.__TAURI__;
    const invoke = tauriInvoke();
    const listen = api.event && api.event.listen;
    if (!invoke || !listen) {
      throw new Error("Tauri 全局 API 不完整（缺少 invoke 或 event.listen）");
    }

    console.info("[CSGL] 正在初始化 Sidecar…");
    sidecar.token = await invoke("sidecar_token");
    sidecar.port = await new Promise((resolve, reject) => {
      const timeout = window.setTimeout(
        () => reject(new Error("后台服务启动超时（10 秒）")),
        10000,
      );
      const settle = (callback) => (event) => {
        window.clearTimeout(timeout);
        callback(event.payload);
      };
      listen("sidecar-ready", settle(resolve));
      listen("sidecar-error", settle((message) => reject(new Error(message))));
      // 事件可能早于监听，主动查询一次已解析的端口。
      invoke("sidecar_port")
        .then((port) => {
          if (port) {
            window.clearTimeout(timeout);
            resolve(port);
          }
        })
        .catch((error) => {
          window.clearTimeout(timeout);
          reject(error);
        });
    });
    console.info("[CSGL] Sidecar 已就绪", { port: sidecar.port });
  })().catch((error) => {
    sidecar.init = null;
    throw error;
  });
  return sidecar.init;
}

async function ensureSidecar() {
  await initSidecar();
  if (isTauriRuntime() && (!sidecar.port || !sidecar.token)) {
    throw new Error("Sidecar 尚未就绪（缺少端口或 Token）");
  }
}

function apiUrl(path) {
  if (!isTauriRuntime() || !sidecar.port) return path;
  return `http://127.0.0.1:${sidecar.port}${path}`;
}

async function apiFetch(path, options = {}) {
  await ensureSidecar();
  const headers = { ...(options.headers || {}) };
  if (sidecar.token) headers["X-CSGL-Token"] = sidecar.token;
  const url = apiUrl(path);
  console.debug("[CSGL] 请求", url, { hasToken: Boolean(sidecar.token) });
  try {
    return await fetch(url, { ...options, headers, mode: "cors" });
  } catch (error) {
    console.error(
      `[CSGL] 请求网络错误: ${error.message}（${url}）`,
      {
        url,
        port: sidecar.port,
        hasToken: Boolean(sidecar.token),
        name: error.name,
        cause: error.cause ? String(error.cause) : undefined,
      },
    );
    throw error;
  }
}

/** 打开自定义输入弹窗，返回用户输入或 null（取消）。 */
function requestInput({ prompt, nodeId, inputCount }) {
  return new Promise((resolve) => {
    inputPrompt.textContent = prompt || "请输入值";
    inputNodeInfo.textContent = `节点：${nodeId || "未知"} · 第 ${
      inputCount + 1
    } 个输入`;
    inputField.value = "";
    inputModal.hidden = false;
    inputField.focus();
    inputResolver = (value) => {
      inputModal.hidden = true;
      inputResolver = null;
      resolve(value);
    };
  });
}

async function runFlow() {
  if (debugTrace.length) stopDebug();
  console.log("[CSGL] runFlow 开始", { nodes: state.nodes.length });
  errorBox.hidden = true;
  errorBox.textContent = "";
  outputBox.textContent = "运行中…";
  errorNodeId = null;
  render();
  const previousOutput = outputBox.textContent;
  const inputValues = [];

  try {
    await ensureSidecar();
    const endpoint = isTauriRuntime() ? "/api/execute" : "/api/run";

    while (true) {
      const payload = { ...serializeFlow(), input_values: inputValues };
      const url = apiUrl(endpoint);
      console.log("[CSGL] 准备发起 POST 请求", url, {
        nodes: payload.nodes.length,
        inputs: inputValues.length,
      });

      const response = await apiFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      console.log("[CSGL] 收到响应", response.status, response.url || url);

      const text = await response.text();
      let data;
      try {
        data = text ? JSON.parse(text) : {};
      } catch {
        throw new Error(`响应不是合法 JSON（HTTP ${response.status}）`);
      }

      if (data.need_input) {
        outputBox.textContent = "等待输入…";
        const value = await requestInput({
          prompt: data.prompt,
          nodeId: data.node_id,
          inputCount: data.input_count || inputValues.length,
        });
        if (value === null) {
          outputBox.textContent = previousOutput;
          return;
        }
        inputValues.push(value);
        continue;
      }

      if (!response.ok) {
        throw new Error(data.error || `请求失败（HTTP ${response.status}）`);
      }
      if (data.success) {
        outputBox.textContent = data.output || "（无输出）";
        return;
      }
      outputBox.textContent = "";
      showError(data.error || "运行失败");
      errorNodeId = data.node_id || null;
      render();
      return;
    }
  } catch (error) {
    console.error(`[CSGL] 运行失败: ${error.message}`, error);
    outputBox.textContent = "";
    showError(`请求失败：${error.message}`);
  }
}

function clearDebugPlay() {
  if (debugTimer !== null) {
    window.clearInterval(debugTimer);
    debugTimer = null;
  }
  debugPlayButton.textContent = "播放";
}

function updateDebugPanel() {
  if (!debugTrace.length || debugIndex < 0) {
    debugStatus.textContent = "未开始调试";
    debugNode.textContent = "";
    debugVars.replaceChildren();
    return;
  }
  const step = debugTrace[debugIndex];
  const node = getNode(step.node_id);
  debugStatus.textContent = `第 ${debugIndex + 1} / ${debugTrace.length} 步`;
  debugNode.textContent = `${step.node_id} · ${
    node && NODE_TYPES[node.type] ? NODE_TYPES[node.type].label : "未知节点"
  } · Python 第 ${step.python_line} 行`;

  debugVars.replaceChildren();
  for (const [name, value] of Object.entries(step.vars || {}).sort(
    ([left], [right]) => left.localeCompare(right),
  )) {
    const row = document.createElement("tr");
    const key = document.createElement("td");
    key.textContent = name;
    const current = document.createElement("td");
    current.textContent = JSON.stringify(value);
    row.append(key, current);
    debugVars.appendChild(row);
  }
}

function showDebugStep(index) {
  if (!debugTrace.length) return;
  debugIndex = Math.max(0, Math.min(index, debugTrace.length - 1));
  debugNodeId = debugTrace[debugIndex].node_id;
  renderCanvas();
  updateDebugPanel();
  updateCodeHighlight();
}

function stopDebug() {
  clearDebugPlay();
  debugTrace = [];
  debugIndex = -1;
  debugNodeId = null;
  renderCanvas();
  updateDebugPanel();
  updateCodeHighlight();
}

function toggleDebugPlay() {
  if (debugTimer !== null) {
    clearDebugPlay();
    return;
  }
  if (!debugTrace.length) return;
  debugPlayButton.textContent = "暂停";
  debugTimer = window.setInterval(() => {
    if (debugIndex >= debugTrace.length - 1) {
      clearDebugPlay();
      return;
    }
    showDebugStep(debugIndex + 1);
  }, 500);
}

async function debugRun() {
  stopDebug();
  errorBox.hidden = true;
  errorBox.textContent = "";
  errorNodeId = null;
  outputBox.textContent = "调试运行中…";
  const inputValues = [];

  try {
    await ensureSidecar();
    const endpoint = isTauriRuntime() ? "/api/execute" : "/api/run";
    while (true) {
      const payload = {
        ...serializeFlow(),
        input_values: inputValues,
        debug: true,
      };
      const response = await apiFetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = JSON.parse((await response.text()) || "{}");

      if (data.need_input) {
        const value = await requestInput({
          prompt: data.prompt,
          nodeId: data.node_id,
          inputCount: data.input_count || inputValues.length,
        });
        if (value === null) {
          outputBox.textContent = "";
          return;
        }
        inputValues.push(value);
        continue;
      }

      if (data.trace) debugTrace = data.trace;
      if (data.trace_warning) console.warn("[CSGL] 调试轨迹", data.trace_warning);

      if (data.success) {
        outputBox.textContent = data.output || "（无输出）";
        showDebugStep(0);
      } else {
        outputBox.textContent = "";
        showError(data.error || "调试运行失败");
        errorNodeId = data.node_id || null;
        if (debugTrace.length) showDebugStep(debugTrace.length - 1);
        else renderCanvas();
      }
      return;
    }
  } catch (error) {
    console.error("[CSGL] 调试运行失败", error);
    outputBox.textContent = "";
    showError(`调试失败：${error.message}`);
  }
}

/** 通过 Tauri 原生对话框保存文本；插件 JS 不可用时回退到 Rust 命令。 */
async function saveTextFile(
  contents,
  {
    defaultName = "flow.snack",
    extensions = ["snack"],
    filterName = "CSGL 流程",
  } = {},
) {
  const api = window.__TAURI__;
  const dialog = api && api.dialog;
  const fs = api && api.fs;
  if (dialog && dialog.save && fs && fs.writeTextFile) {
    const path = await dialog.save({
      defaultPath: defaultName,
      filters: [{ name: filterName, extensions }],
    });
    if (!path) return false;
    await fs.writeTextFile(path, contents);
    return true;
  }
  const invoke = tauriInvoke();
  if (!invoke) return false;
  const saved = await invoke("save_text_file", {
    contents,
    defaultName,
    extensions,
    filterName,
  });
  return saved !== null;
}

/** 通过 Tauri 原生对话框读取文本；取消时返回 null。 */
async function openTextFile({
  extensions = ["snack", "json"],
  filterName = "CSGL 流程",
} = {}) {
  const api = window.__TAURI__;
  const dialog = api && api.dialog;
  const fs = api && api.fs;
  if (dialog && dialog.open && fs && fs.readTextFile) {
    const selected = await dialog.open({
      multiple: false,
      filters: [{ name: filterName, extensions }],
    });
    if (!selected) return null;
    const path = Array.isArray(selected) ? selected[0] : selected;
    return fs.readTextFile(path);
  }
  const invoke = tauriInvoke();
  return invoke ? invoke("open_text_file", { extensions, filterName }) : null;
}

/** 导出文本：Tauri 用原生对话框，浏览器用 Blob 下载。 */
async function exportTextFile(
  contents,
  { extension = "txt", filterName = "CSGL 文本文件" } = {},
) {
  if (isTauriRuntime()) {
    try {
      await saveTextFile(contents, {
        defaultName: `flow.${extension}`,
        extensions: [extension],
        filterName,
      });
    } catch (error) {
      console.error("[CSGL] 导出失败", error);
      showError(`导出失败：${error.message}`);
    }
    return;
  }

  const blob = new Blob([contents], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `flow.${extension}`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** 导入文本：Tauri 用原生对话框，浏览器用临时 file input。 */
function importTextFile(extensions, callback) {
  if (isTauriRuntime()) {
    openTextFile({ extensions, filterName: "CSGL 文本文件" })
      .then((contents) => {
        if (contents !== null && contents !== undefined) callback(contents);
      })
      .catch((error) => {
        console.error("[CSGL] 导入失败", error);
        showError(`导入失败：${error.message}`);
      });
    return;
  }

  const input = document.createElement("input");
  input.type = "file";
  input.accept = extensions.map((extension) => `.${extension}`).join(",");
  input.addEventListener("change", () => {
    const file = input.files && input.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => callback(String(reader.result));
    reader.readAsText(file);
  });
  input.click();
}

async function exportSnack() {
  await exportTextFile(JSON.stringify(serializeFlow(), null, 2), {
    extension: "snack",
    filterName: "CSGL 流程",
  });
}

/** 把导入的 .snack 数据应用到画布。 */
function applySnackData(data) {
  if (!data || !Array.isArray(data.nodes) || !Array.isArray(data.edges)) {
    throw new Error("文件缺少 nodes 或 edges 数组");
  }
  pushHistory();
  state.version = data.version || "0.1";
  state.nodes = data.nodes.map((node) => ({ ...node }));
  state.edges = data.edges.map((edge) => ({ ...edge }));
  selectedId = null;
  errorNodeId = null;
  errorBox.hidden = true;
  outputBox.textContent = "";
  render();
}

function importSnack(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      applySnackData(JSON.parse(String(reader.result)));
    } catch (error) {
      showError(`导入失败：${error.message}`);
    }
  };
  reader.readAsText(file);
}

async function importSnackFromTauri() {
  try {
    const contents = await openTextFile();
    if (contents === null || contents === undefined) return;
    applySnackData(JSON.parse(contents));
  } catch (error) {
    console.error("[CSGL] 导入失败", error);
    showError(`导入失败：${error.message}`);
  }
}

async function exportTxt() {
  await exportTextFile(JSON.stringify(serializeFlow(), null, 2), {
    extension: "txt",
    filterName: "CSGL 文本文件",
  });
}

function importTxt() {
  importTextFile(["txt", "snack"], (text) => {
    try {
      applySnackData(JSON.parse(text));
    } catch (error) {
      console.error("[CSGL] 导入 .txt 失败", error);
      showError("文件内容不是合法的 CSGL 流程文本");
    }
  });
}

async function exportGral() {
  try {
    const response = await apiFetch("/api/gral/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(serializeFlow()),
    });
    const data = JSON.parse((await response.text()) || "{}");
    if (!response.ok || !data.ok) {
      throw new Error(data.error || `请求失败（HTTP ${response.status}）`);
    }
    if (data.warnings && data.warnings.length) {
      console.warn("[CSGL] Gral 导出提示", data.warnings);
    }
    await exportTextFile(data.gral, {
      extension: "gral",
      filterName: "GRAL 文本",
    });
  } catch (error) {
    console.error("[CSGL] 导出 .gral 失败", error);
    showError(`导出 .gral 失败：${error.message}`);
  }
}

function importGral() {
  importTextFile(["gral"], async (text) => {
    try {
      const response = await apiFetch("/api/gral/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = JSON.parse((await response.text()) || "{}");
      if (!data.ok) {
        throw new Error(data.error || "导入失败");
      }
      applySnackData(data.flow);
    } catch (error) {
      console.error("[CSGL] 导入 .gral 失败", error);
      showError(`导入 .gral 失败：${error.message}`);
    }
  });
}

function loadSample() {
  pushHistory();
  state.version = "0.1";
  state.nodes = [
    { id: "n1", type: "start", x: 60, y: 80 },
    { id: "n2", type: "assign", x: 60, y: 180, var: "score", expr: "85" },
    { id: "n3", type: "if", x: 60, y: 280, cond: "score >= 60" },
    { id: "n4", type: "print", x: 20, y: 420, expr: '"及格"' },
    { id: "n5", type: "print", x: 220, y: 420, expr: '"不及格"' },
    { id: "n6", type: "end", x: 120, y: 540 },
  ];
  state.edges = [
    { from: "n1", to: "n2" },
    { from: "n2", to: "n3" },
    { from: "n3", to: "n4", label: "true" },
    { from: "n3", to: "n5", label: "false" },
    { from: "n4", to: "n6" },
    { from: "n5", to: "n6" },
  ];
  selectedId = null;
  errorNodeId = null;
  errorBox.hidden = true;
  outputBox.textContent = "";
  render();
}

function clearCanvas() {
  if (state.nodes.length > 0 || state.edges.length > 0) pushHistory();
  state.nodes = [];
  state.edges = [];
  selectedId = null;
  errorNodeId = null;
  errorBox.hidden = true;
  outputBox.textContent = "";
  render();
}

svg.addEventListener("mousedown", (event) => {
  cancelInertia();
  cancelViewAnimation();
  if (event.button === 1) {
    event.preventDefault();
    startPan(event);
    return;
  }
  if (event.button !== 0) return;

  const point = svgPoint(event);

  const edgeElement = event.target.closest("[data-edge-index]");
  if (edgeElement && !connection && !placementType) {
    selectedEdgeIndex = Number(edgeElement.getAttribute("data-edge-index"));
    selectedId = null;
    errorNodeId = null;
    render();
    event.preventDefault();
    return;
  }

  const group = event.target.closest("[data-node-id]");
  const node = group ? getNode(group.getAttribute("data-node-id")) : null;

  if (placementType) {
    if (!node) {
      placeAt(point);
      event.preventDefault();
    }
    return;
  }

  if (connection) {
    if (node) {
      if (node.id === connection.from) {
        showError("不能连接节点自身。");
        return;
      }
      void completeConnection(node);
    } else {
      cancelConnection();
      render();
    }
    event.preventDefault();
    return;
  }

  if (node) {
    const side = borderSideAt(node, point);
    if (side) {
      svg.style.cursor = "crosshair";
      event.preventDefault();
      startConnection(node.id, side);
      return;
    }

    // 双击检测放在 render 之前，且状态保存在模块级，不受 DOM 重建影响。
    const now = Date.now();
    if (
      lastNodeClick.id === node.id &&
      now - lastNodeClick.time < DOUBLE_CLICK_MS
    ) {
      lastNodeClick = { id: null, time: 0 };
      event.preventDefault();
      selectedId = node.id;
      selectedEdgeIndex = null;
      render();
      focusInspector();
      return;
    }
    lastNodeClick = { id: node.id, time: now };
    selectedId = node.id;
    selectedEdgeIndex = null;
    errorNodeId = null;
    event.preventDefault();
    render();
    return;
  }

  lastNodeClick = { id: null, time: 0 };
  selectedId = null;
  selectedEdgeIndex = null;
  errorNodeId = null;
  render();
  startPan(event);
  event.preventDefault();
});

svg.addEventListener("contextmenu", (event) => {
  const edgeElement = event.target.closest("[data-edge-index]");
  if (!edgeElement) return;
  event.preventDefault();
  deleteEdge(Number(edgeElement.getAttribute("data-edge-index")));
});

svg.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
    // 触控板捏合在浏览器中通常表现为 ctrlKey=true 的 wheel 事件。
    const sensitivity = event.ctrlKey ? 0.01 : 0.0015;
    zoomAt(Math.exp(-delta * sensitivity), event.clientX, event.clientY);
  },
  { passive: false },
);

svg.addEventListener("touchstart", handleTouchStart, { passive: false });
svg.addEventListener("touchmove", handleTouchMove, { passive: false });
svg.addEventListener("touchend", handleTouchEnd);
svg.addEventListener("touchcancel", handleTouchCancel);

window.addEventListener("mousemove", (event) => {
  const point = svgPoint(event);
  if (pan) {
    const now = performance.now();
    const dt = Math.max(1, now - pan.lastTime);
    pan.velocityX = (event.clientX - pan.lastX) / dt;
    pan.velocityY = (event.clientY - pan.lastY) / dt;
    pan.lastX = event.clientX;
    pan.lastY = event.clientY;
    pan.lastTime = now;
    view.x = pan.originX + (event.clientX - pan.startX);
    view.y = pan.originY + (event.clientY - pan.startY);
    applyView();
    return;
  }
  if (placementType) {
    updatePreview(point);
    return;
  }
  if (connection) {
    updateConnection(point);
    return;
  }

  const group =
    event.target && event.target.closest
      ? event.target.closest("[data-node-id]")
      : null;
  const node = group ? getNode(group.getAttribute("data-node-id")) : null;
  svg.style.cursor = node && borderSideAt(node, point) ? "crosshair" : "";
});

window.addEventListener("mouseup", () => {
  if (pan) stopPan(true);
});

window.addEventListener("blur", () => {
  if (pan) stopPan(false);
  cancelSingleTouch();
});

document.getElementById("palette").addEventListener("click", (event) => {
  const button = event.target.closest(".palette-item");
  if (!button) return;
  const type = button.getAttribute("data-type");
  if (placementType === type) cancelPlacement();
  else startPlacement(type);
});

document.getElementById("run-button").addEventListener("click", () => {
  console.log("[CSGL] 点击运行按钮");
  runFlow().catch((error) => {
    console.error("[CSGL] runFlow 未捕获异常", error);
  });
});

debugRunButton.addEventListener("click", () => {
  debugRun().catch((error) => {
    console.error("[CSGL] debugRun 未捕获异常", error);
  });
});
debugPrevButton.addEventListener("click", () => showDebugStep(debugIndex - 1));
debugNextButton.addEventListener("click", () => showDebugStep(debugIndex + 1));
debugPlayButton.addEventListener("click", toggleDebugPlay);
debugStopButton.addEventListener("click", stopDebug);
document.getElementById("export-button").addEventListener("click", exportSnack);
document.getElementById("export-txt-button").addEventListener("click", exportTxt);
document.getElementById("import-txt-button").addEventListener("click", importTxt);
document.getElementById("export-gral-button").addEventListener("click", exportGral);
document.getElementById("import-gral-button").addEventListener("click", importGral);
document.getElementById("sample-button").addEventListener("click", loadSample);
document.getElementById("clear-button").addEventListener("click", clearCanvas);
document.getElementById("import-input").addEventListener("change", (event) => {
  const file = event.target.files && event.target.files[0];
  if (file) importSnack(file);
  event.target.value = "";
});
document.getElementById("import-label").addEventListener("click", (event) => {
  if (!isTauriRuntime()) return;
  event.preventDefault();
  importSnackFromTauri();
});

document.getElementById("delete-node-button").addEventListener("click", () => {
  if (selectedId) deleteNode(selectedId);
});

document.getElementById("zoom-in").addEventListener("click", () => zoomBy(1.2));
document.getElementById("zoom-out").addEventListener("click", () => zoomBy(1 / 1.2));
document.getElementById("zoom-fit").addEventListener("click", fitContent);
document.getElementById("zoom-reset").addEventListener("click", () => {
  cancelInertia();
  cancelViewAnimation();
  view.x = 0;
  view.y = 0;
  view.scale = 1;
  applyView();
});

window.addEventListener("keydown", (event) => {
  if (event.key !== "Delete" && event.key !== "Backspace") return;
  const target = event.target;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable)
  ) {
    return;
  }
  if (selectedEdgeIndex !== null) {
    event.preventDefault();
    deleteEdge(selectedEdgeIndex);
    return;
  }
  if (!selectedId) return;
  event.preventDefault();
  deleteNode(selectedId);
});

window.addEventListener("error", (event) => {
  console.error("[CSGL] 未捕获错误", event.error || event.message);
});

window.addEventListener("unhandledrejection", (event) => {
  console.error("[CSGL] 未处理的 Promise 拒绝", event.reason);
});

if (isTauriRuntime()) {
  window.addEventListener("keydown", (event) => {
    if (event.key !== "F12") return;
    event.preventDefault();
    const invoke = tauriInvoke();
    if (invoke) {
      invoke("open_devtools").catch((error) => {
        console.error("[CSGL] 打开 DevTools 失败", error);
      });
    }
  });
}

document.getElementById("undo-button").addEventListener("click", undo);
document.getElementById("redo-button").addEventListener("click", redo);

window.addEventListener("keydown", (event) => {
  const target = event.target;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.isContentEditable)
  ) {
    return;
  }
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === "z" && !event.shiftKey) {
    event.preventDefault();
    undo();
  } else if (key === "y" || (key === "z" && event.shiftKey)) {
    event.preventDefault();
    redo();
  }
});

inputConfirm.addEventListener("click", () => {
  if (inputResolver) inputResolver(inputField.value);
});
inputCancel.addEventListener("click", () => {
  if (inputResolver) inputResolver(null);
});
inputField.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && inputResolver) {
    event.preventDefault();
    event.stopPropagation();
    inputResolver(inputField.value);
  } else if (event.key === "Escape" && inputResolver) {
    event.preventDefault();
    event.stopPropagation();
    inputResolver(null);
  }
});

codeButton.addEventListener("click", () => {
  if (codeModalOpen) closeCodeModal();
  else openCodeModal();
});
codeClose.addEventListener("click", closeCodeModal);

window.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (placementType) cancelPlacement();
  if (connection) {
    cancelConnection();
    render();
  }
  if (codeModalOpen) closeCodeModal();
});

updateHistoryButtons();
updateDebugPanel();
appendArrowMarker();
svg.appendChild(viewport);
applyView();
render();

console.info("[CSGL] app.js 已加载", {
  tauri: isTauriRuntime(),
  build: "2026-12-13-sidecar",
});
initMode().catch((error) => {
  console.error("[CSGL] 发行模式初始化失败", error);
});
initSidecar().catch((error) => {
  console.error("[CSGL] Sidecar 初始化失败", error);
  showError(`后台服务启动失败：${error.message || error}`);
});
