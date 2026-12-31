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
let validationRequest = 0;
let appMode = "standard";
let settingsValues = {};
let settingsActiveGroup = "全部";
let themeFavoriteIds = new Set();
let customThemes = [];
let autoSaveTimer = null;
let recentDocuments = [];
let errorEntries = [];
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

const BASE_THEME_COLORS = {
  "--bg": "#fffafd",
  "--panel-bg": "#fff4f9",
  "--text": "#3a2433",
  "--muted": "#8a6a7d",
  "--border": "#e6c9d8",
  "--grid": "#f3dfe9",
  "--node-bg": "#ffffff",
  "--node-text": "#3a2433",
  "--node-border": "#8e4a6b",
  "--node-selected": "#d81b60",
  "--edge": "#8e4a6b",
  "--edge-selected": "#d81b60",
  "--error": "#c62828",
  "--debug": "#f9a825",
  "--success": "#2e7d32",
  "--code-bg": "#2b1b26",
  "--code-text": "#ffe8f2",
  "--code-highlight": "rgba(255, 213, 79, 0.38)",
  "--accent": "#d81b60",
};

const REQUIRED_THEME_VARS = [
  "--bg", "--panel-bg", "--text", "--muted", "--border", "--grid",
  "--node-bg", "--node-text", "--node-border", "--node-selected",
  "--edge", "--edge-selected", "--error", "--debug", "--success",
  "--code-bg", "--code-text", "--code-highlight", "--accent",
];

const THEME_ALIASES = {
  "--bg": "--canvas",
  "--panel-bg": "--panel",
  "--node-bg": "--node-fill",
  "--node-border": "--node-stroke",
  "--node-selected": "--selection",
  "--edge-selected": "--selection",
  "--code-highlight": "--highlight-line",
};

function makeTheme(id, name, author, description, category, tags, overrides) {
  return {
    id,
    name,
    author,
    description,
    category,
    tags,
    colors: { ...BASE_THEME_COLORS, ...overrides },
  };
}

const THEME_LIBRARY = [
  makeTheme("devcpp", "Dev-C++ 经典", "CSGL", "Windows 经典 IDE 灰、白底网格与藏蓝选中，标准/教育/实验版默认主题。", "经典", ["浅色", "IDE", "默认"], {
    "--bg": "#ffffff",
    "--panel-bg": "#f0f0f0",
    "--text": "#000000",
    "--muted": "#4d4d4d",
    "--border": "#808080",
    "--grid": "#dcdcdc",
    "--node-bg": "#ffffff",
    "--node-text": "#000000",
    "--node-border": "#404040",
    "--node-selected": "#0a246a",
    "--edge": "#000080",
    "--edge-selected": "#0a246a",
    "--error": "#b00020",
    "--debug": "#a05a00",
    "--success": "#006400",
    "--code-bg": "#ffffff",
    "--code-text": "#000000",
    "--code-highlight": "#cce4ff",
    "--accent": "#0a246a",
  }),
  makeTheme("candy", "Candy 糖果", "CSGL", "品牌糖果色，温暖活泼。", "品牌", ["浅色", "糖果"], {}),
  makeTheme("classroom", "Classroom 经典教室", "CSGL", "浅色高对比，适合课堂投影。", "浅色", ["教育", "高对比"], {
    "--bg": "#ffffff", "--panel-bg": "#f1f3f4", "--text": "#1f2328",
    "--muted": "#5f6b7a", "--border": "#c7ccd4", "--grid": "#e8eaed",
    "--node-bg": "#ffffff", "--node-border": "#30343b", "--edge": "#30343b",
    "--node-selected": "#0b57d0", "--accent": "#0b57d0", "--error": "#b3261e",
    "--debug": "#b26a00", "--success": "#1b6b34", "--code-bg": "#0d1117",
    "--code-text": "#e6edf3", "--code-highlight": "rgba(255, 214, 0, 0.45)",
  }),
  makeTheme("dark", "Dark Geek 暗夜极客", "CSGL", "深色 IDE 风格，实验版默认。", "深色", ["暗色", "极客"], {
    "--bg": "#0f1419", "--panel-bg": "#161d24", "--text": "#e6edf3",
    "--muted": "#9aa7b4", "--border": "#2b3640", "--grid": "#1b242d",
    "--node-bg": "#1b242d", "--node-border": "#8fb3d9", "--edge": "#8fb3d9",
    "--node-selected": "#58a6ff", "--accent": "#58a6ff", "--error": "#ff7b72",
    "--debug": "#ffd54f", "--code-bg": "#0b0f14", "--code-text": "#e6edf3",
  }),
  makeTheme("high-contrast", "High Contrast 高对比", "CSGL", "黑白高对比，无障碍与投影备用。", "高对比", ["无障碍", "投影"], {
    "--bg": "#ffffff", "--panel-bg": "#ffffff", "--text": "#000000",
    "--muted": "#333333", "--border": "#000000", "--grid": "#dddddd",
    "--node-bg": "#ffffff", "--node-border": "#000000", "--edge": "#000000",
    "--node-selected": "#0000cc", "--accent": "#0000cc", "--error": "#b00020",
    "--debug": "#b00020", "--code-bg": "#000000", "--code-text": "#ffffff",
    "--code-highlight": "#ffeb3b",
  }),
  makeTheme("solarized", "Solarized Light", "Ethan Schoonover", "经典暖色低刺激配色。", "复古", ["浅色", "暖色"], {
    "--bg": "#fdf6e3", "--panel-bg": "#eee8d5", "--text": "#073642",
    "--muted": "#586e75", "--border": "#93a1a1", "--grid": "#e6dfc8",
    "--node-bg": "#fffdf5", "--node-border": "#268bd2", "--edge": "#268bd2",
    "--node-selected": "#d33682", "--accent": "#d33682", "--error": "#dc322f",
    "--debug": "#b58900", "--code-bg": "#002b36", "--code-text": "#93a1a1",
  }),
  makeTheme("nord", "Nord", "Arctic Ice Studio", "冷静的蓝灰色极简风。", "深色", ["蓝灰", "极简"], {
    "--bg": "#2e3440", "--panel-bg": "#3b4252", "--text": "#eceff4",
    "--muted": "#d8dee9", "--border": "#4c566a", "--grid": "#3b4252",
    "--node-bg": "#3b4252", "--node-border": "#88c0d0", "--edge": "#88c0d0",
    "--node-selected": "#81a1c1", "--accent": "#88c0d0", "--error": "#bf616a",
    "--debug": "#ebcb8b", "--code-bg": "#242933", "--code-text": "#e5e9f0",
  }),
  makeTheme("dracula", "Dracula", "Zeno Rocha", "高饱和紫青暗色主题。", "深色", ["紫色", "暗色"], {
    "--bg": "#282a36", "--panel-bg": "#343746", "--text": "#f8f8f2",
    "--muted": "#6272a4", "--border": "#44475a", "--grid": "#343746",
    "--node-bg": "#343746", "--node-border": "#bd93f9", "--edge": "#8be9fd",
    "--node-selected": "#ff79c6", "--accent": "#ff79c6", "--error": "#ff5555",
    "--debug": "#f1fa8c", "--code-bg": "#21222c", "--code-text": "#f8f8f2",
  }),
  makeTheme("catppuccin", "Catppuccin Mocha", "Catppuccin", "柔和低对比的暗色系。", "深色", ["粉紫", "柔和"], {
    "--bg": "#1e1e2e", "--panel-bg": "#181825", "--text": "#cdd6f4",
    "--muted": "#a6adc8", "--border": "#313244", "--grid": "#313244",
    "--node-bg": "#313244", "--node-border": "#cba6f7", "--edge": "#89b4fa",
    "--node-selected": "#f5c2e7", "--accent": "#f5c2e7", "--error": "#f38ba8",
    "--debug": "#f9e2af", "--code-bg": "#11111b", "--code-text": "#cdd6f4",
  }),
  makeTheme("tokyo-night", "Tokyo Night", "enkia", "东京夜景的蓝紫霓虹。", "深色", ["蓝紫", "霓虹"], {
    "--bg": "#1a1b26", "--panel-bg": "#16161e", "--text": "#c0caf5",
    "--muted": "#565f89", "--border": "#292e42", "--grid": "#1f2335",
    "--node-bg": "#24283b", "--node-border": "#7aa2f7", "--edge": "#bb9af7",
    "--node-selected": "#7dcfff", "--accent": "#7dcfff", "--error": "#f7768e",
    "--debug": "#e0af68", "--code-bg": "#16161e", "--code-text": "#c0caf5",
  }),
  makeTheme("monokai", "Monokai", "Wimer Hazenberg", "经典高饱和代码配色。", "复古", ["代码", "高饱和"], {
    "--bg": "#272822", "--panel-bg": "#1e1f1c", "--text": "#f8f8f2",
    "--muted": "#a6a69c", "--border": "#49483e", "--grid": "#3e3d32",
    "--node-bg": "#3e3d32", "--node-border": "#a6e22e", "--edge": "#f92672",
    "--node-selected": "#66d9ef", "--accent": "#66d9ef", "--error": "#f92672",
    "--debug": "#e6db74", "--code-bg": "#1e1f1c", "--code-text": "#f8f8f2",
  }),
  makeTheme("paper", "Paper 纸张", "CSGL", "米白纸张与墨色，适合阅读。", "浅色", ["纸张", "阅读"], {
    "--bg": "#f8f5ec", "--panel-bg": "#efe9dc", "--text": "#2f2a24",
    "--muted": "#7a7163", "--border": "#d8cfbf", "--grid": "#eee7d9",
    "--node-bg": "#fffdf8", "--node-border": "#6b5b45", "--edge": "#8a6f4d",
    "--node-selected": "#8a5a2b", "--accent": "#8a5a2b", "--error": "#a33a2a",
    "--debug": "#b07d2b", "--code-bg": "#2f2a24", "--code-text": "#f8f5ec",
  }),
  makeTheme("neon", "Neon 霓虹", "CSGL", "高饱和霓虹，适合演示与实验。", "霓虹", ["霓虹", "演示"], {
    "--bg": "#0b0b16", "--panel-bg": "#12122a", "--text": "#f2f0ff",
    "--muted": "#8f8bd0", "--border": "#2d2a6b", "--grid": "#1a1840",
    "--node-bg": "#171636", "--node-border": "#ff2fd0", "--edge": "#00f0ff",
    "--node-selected": "#ff2fd0", "--accent": "#ff2fd0", "--error": "#ff3b6b",
    "--debug": "#ffe600", "--code-bg": "#070711", "--code-text": "#f2f0ff",
  }),
  makeTheme("sakura", "Sakura 樱花", "CSGL", "柔和樱花粉，适合轻量课堂。", "浅色", ["粉色", "柔和"], {
    "--bg": "#fff7fa", "--panel-bg": "#ffeaf2", "--text": "#4a2b38",
    "--muted": "#9a6b80", "--border": "#f2c6d8", "--grid": "#fbe3ec",
    "--node-bg": "#ffffff", "--node-border": "#d46a8f", "--edge": "#d46a8f",
    "--node-selected": "#c2185b", "--accent": "#c2185b", "--error": "#b00020",
    "--debug": "#c98a00", "--code-bg": "#3b1f2b", "--code-text": "#ffe8f2",
  }),
  makeTheme("ocean", "Ocean 海洋", "CSGL", "清爽海蓝，适合长时间阅读。", "自然", ["蓝色", "清新"], {
    "--bg": "#eef7fb", "--panel-bg": "#dff0f7", "--text": "#0b3346",
    "--muted": "#4d7a8c", "--border": "#a9cfdd", "--grid": "#dcecf3",
    "--node-bg": "#ffffff", "--node-border": "#147d9e", "--edge": "#147d9e",
    "--node-selected": "#006d8f", "--accent": "#006d8f", "--error": "#b3261e",
    "--debug": "#b26a00", "--code-bg": "#062a3a", "--code-text": "#d9f2fb",
  }),
  makeTheme("matrix", "Matrix 矩阵", "CSGL", "绿色终端风，实验性展示。", "霓虹", ["绿色", "终端"], {
    "--bg": "#050805", "--panel-bg": "#0a140a", "--text": "#b7ffb7",
    "--muted": "#4f8a4f", "--border": "#1e4d1e", "--grid": "#0d1f0d",
    "--node-bg": "#0b160b", "--node-border": "#33ff33", "--edge": "#33ff33",
    "--node-selected": "#7dff7d", "--accent": "#7dff7d", "--error": "#ff5555",
    "--debug": "#d4ff33", "--code-bg": "#020402", "--code-text": "#b7ffb7",
  }),
];

const THEMES = THEME_LIBRARY.map((theme) => theme.id);
const DEFAULT_THEME = {
  standard: "devcpp",
  edu: "devcpp",
  experimental: "devcpp",
};

function getTheme(themeId) {
  return (
    [...THEME_LIBRARY, ...customThemes].find((theme) => theme.id === themeId) ||
    THEME_LIBRARY[0]
  );
}

function deriveThemeColors(theme) {
  const colors = { ...theme.colors };
  const derived = {
    "--toolbar": colors["--panel-bg"],
    "--surface": colors["--node-bg"],
    "--surface-2": colors["--panel-bg"],
    "--code-muted": colors["--muted"],
    "--shadow": "rgba(0, 0, 0, 0.2)",
    "--danger": colors["--error"],
  };
  for (const [canonical, legacy] of Object.entries(THEME_ALIASES)) {
    if (colors[canonical] !== undefined) derived[legacy] = colors[canonical];
  }
  return { ...derived, ...colors };
}

function applyTheme(name, persist = false) {
  const theme = getTheme(name);
  document.documentElement.dataset.theme = theme.id;
  for (const [variable, value] of Object.entries(deriveThemeColors(theme))) {
    document.documentElement.style.setProperty(variable, value);
  }
  if (themeSelect) themeSelect.value = theme.id;
  if (persist) localStorage.setItem("csgl-theme", theme.id);
}

function initTheme() {
  const legacy = localStorage.getItem("csgl-theme");
  const explicit = legacy || settingsValues["appearance.theme"];
  const theme = getTheme(explicit || DEFAULT_THEME[appMode] || "devcpp").id;
  settingsValues["appearance.theme"] = theme;
  applyTheme(theme);
  saveSettings();
  renderThemeMarket();
}

function updateStatusBar() {
  if (statusZoom) statusZoom.textContent = `${Math.round(view.scale * 100)}%`;
  if (statusSelection) {
    const edge =
      selectedEdgeIndex !== null ? state.edges[selectedEdgeIndex] : null;
    const node = getNode(selectedId);
    if (edge) {
      statusSelection.textContent = `连线 ${edge.from} → ${edge.to}`;
    } else if (node) {
      statusSelection.textContent = `${node.id} · ${
        NODE_TYPES[node.type] ? NODE_TYPES[node.type].label : node.type
      }`;
    } else {
      statusSelection.textContent = "未选中";
    }
  }
  if (statusMode) {
    statusMode.textContent = (MODE_META[appMode] || MODE_META.standard).label;
  }
  if (statusDebug) {
    statusDebug.textContent =
      debugTrace.length && debugIndex >= 0
        ? `调试：第 ${debugIndex + 1}/${debugTrace.length} 步`
        : "调试：未开始";
  }
}

const SETTINGS_STORAGE_KEY = "csgl-settings";
const SETTINGS_VERSION = 1;
const SETTINGS_SCHEMA = [];

function registerSetting(definition) {
  SETTINGS_SCHEMA.push(definition);
  return definition;
}

function settingsDefaults() {
  return Object.fromEntries(
    SETTINGS_SCHEMA.map((item) => [item.key, item.defaultValue]),
  );
}

function loadSettings() {
  const defaults = settingsDefaults();
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_STORAGE_KEY) || "null");
    if (!raw || typeof raw !== "object" || !raw.values) return defaults;
    const migrated = raw.version === SETTINGS_VERSION ? raw.values : {};
    return { ...defaults, ...migrated };
  } catch (error) {
    console.warn("[CSGL] 设置解析失败，使用默认值", error);
    return defaults;
  }
}

function saveSettings() {
  localStorage.setItem(
    SETTINGS_STORAGE_KEY,
    JSON.stringify({ version: SETTINGS_VERSION, values: settingsValues }),
  );
}

function getSetting(key) {
  if (key in settingsValues) return settingsValues[key];
  const definition = SETTINGS_SCHEMA.find((item) => item.key === key);
  return definition ? definition.defaultValue : undefined;
}

function setSetting(key, value, { persist = true, apply = true } = {}) {
  settingsValues[key] = value;
  if (persist) saveSettings();
  if (apply) {
    const definition = SETTINGS_SCHEMA.find((item) => item.key === key);
    if (definition && typeof definition.apply === "function") {
      definition.apply(value);
    }
  }
}

function applyAllSettings() {
  for (const definition of SETTINGS_SCHEMA) {
    if (typeof definition.apply === "function") {
      definition.apply(settingsValues[definition.key]);
    }
  }
}

function settingRequirementMet(definition) {
  if (!definition.requires) return true;
  if (definition.requires === "experimental") return appMode === "experimental";
  if (definition.requires === "function") {
    return Boolean(CAPABILITIES[appMode] && CAPABILITIES[appMode].functions);
  }
  return true;
}

const RECENT_STORAGE_KEY = "csgl-recent";

function draftKey() {
  return `csgl-draft-${appMode}`;
}

function setupAutoSave() {
  if (autoSaveTimer !== null) {
    window.clearInterval(autoSaveTimer);
    autoSaveTimer = null;
  }
  if (!getSetting("general.autoSave")) return;
  const seconds = Math.max(
    5,
    Number(getSetting("general.autoSaveInterval")) || 30,
  );
  autoSaveTimer = window.setInterval(() => {
    localStorage.setItem(
      draftKey(),
      JSON.stringify({ savedAt: Date.now(), flow: serializeFlow() }),
    );
  }, seconds * 1000);
}

function clearDraft() {
  localStorage.removeItem(draftKey());
}

function offerDraftRestore() {
  if (!getSetting("general.restoreDraft")) return;
  try {
    const raw = localStorage.getItem(draftKey());
    if (!raw) return;
    const draft = JSON.parse(raw);
    const flow = draft.flow || draft;
    if (!flow || !Array.isArray(flow.nodes) || !Array.isArray(flow.edges)) {
      return;
    }
    const when = draft.savedAt
      ? new Date(draft.savedAt).toLocaleString()
      : "上次";
    if (
      window.confirm(
        `发现 ${when} 的未保存草稿，是否恢复？\n选择“取消”将丢弃该草稿。`,
      )
    ) {
      applySnackData(flow);
    } else {
      clearDraft();
    }
  } catch (error) {
    console.warn("[CSGL] 草稿恢复失败", error);
  }
}

function loadRecentDocuments() {
  try {
    const parsed = JSON.parse(localStorage.getItem(RECENT_STORAGE_KEY) || "[]");
    recentDocuments = Array.isArray(parsed) ? parsed : [];
  } catch {
    recentDocuments = [];
  }
}

function saveRecentDocuments() {
  localStorage.setItem(
    RECENT_STORAGE_KEY,
    JSON.stringify(recentDocuments),
  );
}

function recordRecent(name) {
  const entry = {
    name: name || "未命名流程",
    savedAt: Date.now(),
    flow: serializeFlow(),
  };
  const limit = Math.max(0, Number(getSetting("general.recentFiles")) || 5);
  recentDocuments = [
    entry,
    ...recentDocuments.filter((item) => item.name !== entry.name),
  ].slice(0, limit);
  saveRecentDocuments();
  renderRecentFiles();
}

function addErrorEntry({
  nodeId = "",
  code = "ERROR",
  message = "",
  level = "L3",
}) {
  errorEntries.push({ nodeId, code, message, level });
  renderErrorList();
}

function clearErrors() {
  errorEntries = [];
  renderErrorList();
}

function renderErrorList() {
  const list = document.getElementById("error-list");
  const badge = document.getElementById("error-count");
  if (badge) {
    badge.textContent = String(errorEntries.length);
    badge.hidden = errorEntries.length === 0;
  }
  if (!list) return;
  list.replaceChildren();
  if (errorEntries.length === 0) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "暂无错误";
    list.appendChild(hint);
    return;
  }
  for (const entry of errorEntries) {
    const button = document.createElement("button");
    button.className = "error-item";
    button.textContent = `[${entry.level}] ${entry.nodeId || "-"} · ${
      entry.code
    } · ${entry.message}`;
    button.addEventListener("click", () => {
      selectedId = entry.nodeId || null;
      selectedEdgeIndex = null;
      errorNodeId = entry.nodeId || null;
      render();
    });
    list.appendChild(button);
  }
}

function renderRecentFiles() {
  const container = document.getElementById("recent-files");
  if (!container) return;
  container.replaceChildren();
  if (recentDocuments.length === 0) {
    const hint = document.createElement("p");
    hint.className = "hint";
    hint.textContent = "暂无最近文件";
    container.appendChild(hint);
    return;
  }
  for (const entry of recentDocuments) {
    const button = document.createElement("button");
    button.textContent = `${entry.name} · ${new Date(
      entry.savedAt,
    ).toLocaleDateString()}`;
    button.addEventListener("click", () => {
      applySnackData(entry.flow);
    });
    container.appendChild(button);
  }
}

function registerCoreSettings() {
  registerSetting({
    key: "general.confirmDelete", group: "通用", level: "basic",
    type: "boolean", label: "删除前确认", defaultValue: true,
    description: "删除节点或连接线前弹出确认。",
  });
  registerSetting({
    key: "general.autoSave", group: "通用", level: "advanced",
    type: "boolean", label: "自动保存草稿", defaultValue: false,
    description: "定期把当前流程写入本地草稿。", apply: setupAutoSave,
  });
  registerSetting({
    key: "general.autoSaveInterval", group: "通用", level: "advanced",
    type: "number", label: "自动保存间隔（秒）", defaultValue: 30,
    min: 5, max: 600, step: 5, apply: setupAutoSave,
  });
  registerSetting({
    key: "general.restoreDraft", group: "通用", level: "advanced",
    type: "boolean", label: "启动时恢复草稿", defaultValue: true,
  });
  registerSetting({
    key: "general.recentFiles", group: "通用", level: "advanced",
    type: "number", label: "最近文件数量", defaultValue: 5,
    min: 0, max: 20, description: "预留项，当前版本不展示最近文件列表。",
  });
  registerSetting({
    key: "general.language", group: "通用", level: "advanced",
    type: "select", label: "界面语言", defaultValue: "zh-CN",
    options: [
      { value: "zh-CN", label: "简体中文" },
      { value: "en-US", label: "English（占位）" },
    ],
    description: "语言切换为占位项，当前仅提供中文界面。",
  });

  registerSetting({
    key: "appearance.theme", group: "外观", level: "basic",
    type: "select", label: "美术风格", defaultValue: "",
    options: [
      { value: "", label: "按版本默认" },
      ...THEME_LIBRARY.map((theme) => ({ value: theme.id, label: theme.name })),
    ],
    apply: (value) => {
      if (value) applyTheme(value, true);
    },
  });
  registerSetting({
    key: "appearance.zoom", group: "外观", level: "basic",
    type: "number", label: "界面缩放", defaultValue: 1,
    min: 0.8, max: 1.3, step: 0.05,
    apply: (value) => { appElement.style.zoom = String(value); },
  });
  registerSetting({
    key: "appearance.fontSize", group: "外观", level: "basic",
    type: "number", label: "字体大小（px）", defaultValue: 14,
    min: 11, max: 20, step: 1,
    apply: (value) => {
      document.documentElement.style.setProperty("--ui-font-size", `${value}px`);
    },
  });
  registerSetting({
    key: "appearance.fontFamily", group: "外观", level: "basic",
    type: "select", label: "字体族", defaultValue: "system",
    options: [
      { value: "system", label: "系统" },
      { value: "mono", label: "等宽" },
      { value: "rounded", label: "圆体" },
    ],
    apply: (value) => {
      const families = {
        system: '"Microsoft YaHei", "SimSun", Tahoma, Arial, sans-serif',
        mono: 'Consolas, "Courier New", "Microsoft YaHei", monospace',
        rounded: '"Comic Sans MS", "Microsoft YaHei", system-ui, sans-serif',
      };
      document.documentElement.style.setProperty(
        "--ui-font-family",
        families[value] || families.system,
      );
    },
  });
  registerSetting({
    key: "appearance.animations", group: "外观", level: "advanced",
    type: "boolean", label: "界面动画", defaultValue: true,
    apply: (value) => document.body.classList.toggle("no-animations", !value),
  });
  registerSetting({
    key: "appearance.compact", group: "外观", level: "advanced",
    type: "boolean", label: "紧凑模式", defaultValue: false,
    apply: (value) => document.body.classList.toggle("compact", Boolean(value)),
  });

  registerSetting({
    key: "canvas.snapEnabled", group: "画布", level: "basic",
    type: "boolean", label: "启用磁吸吸附", defaultValue: true,
    apply: (value) => {
      const toggle = document.getElementById("snapToggle");
      if (toggle) toggle.checked = Boolean(value);
    },
  });
  registerSetting({
    key: "canvas.snapDistance", group: "画布", level: "advanced",
    type: "number", label: "磁吸距离（px）", defaultValue: 20,
    min: 5, max: 80, step: 1,
  });
  registerSetting({
    key: "canvas.gridVisible", group: "画布", level: "basic",
    type: "boolean", label: "显示网格", defaultValue: true,
    apply: (value) => canvasWrap.classList.toggle("grid-hidden", !value),
  });
  registerSetting({
    key: "canvas.gridSize", group: "画布", level: "advanced",
    type: "number", label: "网格大小（px）", defaultValue: 24,
    min: 8, max: 80, step: 4,
  });
  registerSetting({
    key: "canvas.zoomSensitivity", group: "画布", level: "advanced",
    type: "number", label: "滚轮缩放灵敏度", defaultValue: 1,
    min: 0.2, max: 3, step: 0.1,
  });
  registerSetting({
    key: "canvas.continuousPlacement", group: "画布", level: "advanced",
    type: "boolean", label: "连续放置模式", defaultValue: false,
    description: "放置一个节点后继续保持该类型的放置模式。",
  });
  registerSetting({
    key: "canvas.showNodeId", group: "画布", level: "basic",
    type: "boolean", label: "节点显示 ID", defaultValue: true,
  });
  registerSetting({
    key: "canvas.showSummary", group: "画布", level: "basic",
    type: "boolean", label: "节点显示摘要", defaultValue: true,
  });
  registerSetting({
    key: "canvas.edgeWidth", group: "画布", level: "advanced",
    type: "number", label: "连线粗细", defaultValue: 2,
    min: 1, max: 6, step: 1,
    apply: (value) => {
      document.documentElement.style.setProperty("--edge-width", String(value));
    },
  });

  registerSetting({
    key: "runtime.debugSpeed", group: "运行与调试", level: "basic",
    type: "number", label: "调试播放速度（ms）", defaultValue: 500,
    min: 100, max: 3000, step: 100,
  });
  registerSetting({
    key: "runtime.maxTraceSteps", group: "运行与调试", level: "advanced",
    type: "number", label: "最大 trace 步数", defaultValue: 2000,
    min: 10, max: 5000, step: 10,
    description: "后端仍会按当前版本的上限再次截断。",
  });
  registerSetting({
    key: "runtime.highlightTrace", group: "运行与调试", level: "basic",
    type: "boolean", label: "高亮执行轨迹", defaultValue: true,
  });
  registerSetting({
    key: "runtime.clearOutput", group: "运行与调试", level: "basic",
    type: "boolean", label: "运行前清空输出", defaultValue: true,
  });
  registerSetting({
    key: "runtime.showLocalVars", group: "运行与调试", level: "advanced",
    type: "boolean", label: "变量面板显示局部变量", defaultValue: true,
    description: "当前后端快照已合并局部变量，此项为后续细化预留。",
  });
  registerSetting({
    key: "runtime.autoScrollDebug", group: "运行与调试", level: "basic",
    type: "boolean", label: "自动滚动到当前节点", defaultValue: true,
  });

  registerSetting({
    key: "code.fontSize", group: "代码预览", level: "basic",
    type: "number", label: "代码字号（px）", defaultValue: 12,
    min: 9, max: 20, step: 1,
    apply: (value) => {
      document.documentElement.style.setProperty(
        "--code-font-size",
        `${value}px`,
      );
    },
  });
  registerSetting({
    key: "code.wrap", group: "代码预览", level: "basic",
    type: "boolean", label: "自动换行", defaultValue: false,
    apply: (value) => {
      const element = document.getElementById("code-view");
      if (element) element.classList.toggle("wrap", Boolean(value));
    },
  });
  registerSetting({
    key: "code.lineNumbers", group: "代码预览", level: "basic",
    type: "boolean", label: "显示行号", defaultValue: true,
    apply: (value) => {
      const element = document.getElementById("code-view");
      if (element) element.classList.toggle("no-line-numbers", !value);
    },
  });
  registerSetting({
    key: "code.position", group: "代码预览", level: "advanced",
    type: "select", label: "代码面板位置", defaultValue: "right",
    options: [
      { value: "right", label: "右侧" },
      { value: "bottom", label: "底部" },
    ],
    apply: (value) => {
      if (codeModal) codeModal.classList.toggle("bottom", value === "bottom");
    },
  });
  registerSetting({
    key: "code.clickHighlight", group: "代码预览", level: "basic",
    type: "boolean", label: "点击节点高亮代码", defaultValue: true,
  });

  registerSetting({
    key: "files.defaultExtension", group: "文件与兼容", level: "basic",
    type: "select", label: "默认导出后缀", defaultValue: "snack",
    options: [
      { value: "snack", label: ".snack" },
      { value: "txt", label: ".txt" },
    ],
  });
  registerSetting({
    key: "files.gralWarning", group: "文件与兼容", level: "advanced",
    type: "boolean", label: "导出 .gral 时提示不支持项", defaultValue: true,
  });
  registerSetting({
    key: "files.asciiPathHint", group: "文件与兼容", level: "advanced",
    type: "boolean", label: "提示 Graly 需要 ASCII 路径", defaultValue: true,
  });

  registerSetting({
    key: "security.allowThemeChange", group: "安全与版本", level: "basic",
    type: "boolean", label: "允许学生更改主题", defaultValue: true,
    description: "关闭后主题选择与外观市场应用按钮会被禁用。",
    apply: (value) => {
      if (themeSelect) themeSelect.disabled = !value;
    },
  });
  registerSetting({
    key: "security.experimentalFeatures", group: "安全与版本",
    level: "experimental", type: "boolean", label: "实验性功能开关",
    defaultValue: false, requires: "experimental",
    description: "仅实验版可用；不影响后端节点权限。",
  });
  registerSetting({
    key: "security.tokenStatus", group: "安全与版本", level: "basic",
    type: "info", label: "Token 状态", defaultValue: "",
    description: "Token 由 Rust 在运行时生成，不写入磁盘或 .snack。",
  });
  registerSetting({
    key: "security.eduSandboxInfo", group: "安全与版本", level: "basic",
    type: "info", label: "教育版沙盒", defaultValue: "",
    description: "教育版继续使用白名单沙盒、执行超时和节点白名单。",
  });
}

function loadThemeFavorites() {
  try {
    themeFavoriteIds = new Set(
      JSON.parse(localStorage.getItem("csgl-theme-favorites") || "[]"),
    );
  } catch {
    themeFavoriteIds = new Set();
  }
}

function saveThemeFavorites() {
  localStorage.setItem(
    "csgl-theme-favorites",
    JSON.stringify([...themeFavoriteIds]),
  );
}

function loadCustomThemes() {
  try {
    const parsed = JSON.parse(localStorage.getItem("csgl-theme-custom") || "[]");
    customThemes = Array.isArray(parsed)
      ? parsed.filter((theme) => theme && theme.id && theme.colors)
      : [];
  } catch {
    customThemes = [];
  }
}

function saveCustomThemes() {
  localStorage.setItem("csgl-theme-custom", JSON.stringify(customThemes));
}

function renderThemeSelect() {
  if (!themeSelect) return;
  themeSelect.replaceChildren();
  for (const theme of [...THEME_LIBRARY, ...customThemes]) {
    const option = document.createElement("option");
    option.value = theme.id;
    option.textContent = theme.name;
    themeSelect.appendChild(option);
  }
  const current = document.documentElement.dataset.theme || "candy";
  themeSelect.value = getTheme(current).id;
}

function renderSettingRow(definition) {
  const available = settingRequirementMet(definition);
  const row = document.createElement("div");
  row.className = "setting-row";
  if (!available) row.classList.add("disabled");

  const head = document.createElement("div");
  head.className = "setting-head";
  const label = document.createElement("span");
  label.className = "setting-label";
  label.textContent = definition.label;
  const level = document.createElement("span");
  level.className = "hint";
  level.textContent = definition.level;
  head.append(label, level);
  row.appendChild(head);

  if (definition.description) {
    const description = document.createElement("p");
    description.className = "setting-desc";
    description.textContent = definition.description;
    row.appendChild(description);
  }

  const control = document.createElement("div");
  control.className = "setting-control";
  const value = settingsValues[definition.key];

  if (definition.type === "boolean") {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = Boolean(value);
    input.disabled = !available;
    input.addEventListener("change", () => {
      setSetting(definition.key, input.checked);
    });
    control.appendChild(input);
  } else if (definition.type === "select") {
    const select = document.createElement("select");
    for (const option of definition.options || []) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label;
      select.appendChild(item);
    }
    select.value = value;
    select.disabled = !available;
    select.addEventListener("change", () => {
      setSetting(definition.key, select.value);
      if (definition.key === "appearance.theme") renderThemeMarket();
    });
    control.appendChild(select);
  } else if (definition.type === "number") {
    const input = document.createElement("input");
    input.type = "number";
    if (definition.min !== undefined) input.min = String(definition.min);
    if (definition.max !== undefined) input.max = String(definition.max);
    if (definition.step !== undefined) input.step = String(definition.step);
    input.value = String(value);
    input.disabled = !available;
    input.addEventListener("change", () => {
      let parsed = Number(input.value);
      if (!Number.isFinite(parsed)) parsed = definition.defaultValue;
      if (definition.min !== undefined) parsed = Math.max(definition.min, parsed);
      if (definition.max !== undefined) parsed = Math.min(definition.max, parsed);
      input.value = String(parsed);
      setSetting(definition.key, parsed);
    });
    control.appendChild(input);
  } else if (definition.type === "text") {
    const input = document.createElement("input");
    input.type = "text";
    input.value = String(value || "");
    input.disabled = !available;
    input.addEventListener("change", () => {
      setSetting(definition.key, input.value);
    });
    control.appendChild(input);
  } else if (definition.type === "info") {
    const info = document.createElement("span");
    info.className = "hint";
    info.textContent = definition.description || "";
    control.appendChild(info);
  }

  if (!available) {
    const note = document.createElement("span");
    note.className = "setting-version-note";
    note.textContent = "受当前版本限制";
    control.appendChild(note);
  }

  row.appendChild(control);
  return row;
}

function renderSettings() {
  if (!settingsList) return;
  const query = (settingsSearch.value || "").trim().toLowerCase();
  const level = settingsLevel.value || "all";
  const groups = [
    "全部",
    ...new Set(SETTINGS_SCHEMA.map((item) => item.group)),
  ];

  settingsGroups.replaceChildren();
  for (const group of groups) {
    const button = document.createElement("button");
    button.textContent = group;
    if (group === settingsActiveGroup) button.classList.add("active");
    button.addEventListener("click", () => {
      settingsActiveGroup = group;
      renderSettings();
    });
    settingsGroups.appendChild(button);
  }

  settingsList.replaceChildren();
  for (const definition of SETTINGS_SCHEMA) {
    if (
      settingsActiveGroup !== "全部" &&
      definition.group !== settingsActiveGroup
    ) {
      continue;
    }
    if (level !== "all" && definition.level !== level) continue;
    const haystack = `${definition.label} ${
      definition.description || ""
    } ${definition.key}`.toLowerCase();
    if (query && !haystack.includes(query)) continue;
    settingsList.appendChild(renderSettingRow(definition));
  }
}

function renderThemeMarket() {
  if (!themeGrid) return;
  const query = (themeSearch.value || "").trim().toLowerCase();
  const category = themeCategory.value || "all";
  const themes = [...THEME_LIBRARY, ...customThemes];

  const categories = ["all", ...new Set(themes.map((theme) => theme.category))];
  const previousCategory = themeCategory.value;
  themeCategory.replaceChildren();
  for (const item of categories) {
    const option = document.createElement("option");
    option.value = item;
    option.textContent = item === "all" ? "全部分类" : item;
    themeCategory.appendChild(option);
  }
  themeCategory.value = categories.includes(previousCategory)
    ? previousCategory
    : "all";

  themeGrid.replaceChildren();
  const activeTheme = document.documentElement.dataset.theme;
  for (const theme of themes) {
    if (category !== "all" && theme.category !== category) continue;
    const haystack = `${theme.name} ${theme.description} ${theme.tags.join(" ")}`.toLowerCase();
    if (query && !haystack.includes(query)) continue;

    const card = document.createElement("div");
    card.className = "theme-card";
    card.dataset.theme = theme.id;
    if (theme.id === activeTheme) card.classList.add("active");

    const preview = document.createElement("div");
    preview.className = "theme-preview";
    preview.style.background = theme.colors["--bg"];
    const first = document.createElement("div");
    first.className = "preview-node";
    first.style.background = theme.colors["--node-bg"];
    first.style.borderColor = theme.colors["--node-border"];
    first.style.left = "12px";
    first.style.top = "12px";
    const second = document.createElement("div");
    second.className = "preview-node";
    second.style.background = theme.colors["--node-bg"];
    second.style.borderColor = theme.colors["--node-border"];
    second.style.left = "104px";
    second.style.top = "44px";
    const edge = document.createElement("div");
    edge.className = "preview-edge";
    edge.style.background = theme.colors["--edge"];
    edge.style.left = "60px";
    edge.style.top = "34px";
    edge.style.width = "48px";
    edge.style.transform = "rotate(31deg)";
    const code = document.createElement("div");
    code.className = "preview-code";
    code.style.background = theme.colors["--code-bg"];
    code.style.borderLeft = `4px solid ${theme.colors["--code-highlight"]}`;
    preview.append(first, second, edge, code);

    const meta = document.createElement("div");
    meta.className = "theme-meta";
    const name = document.createElement("span");
    name.className = "theme-name";
    name.textContent = theme.name;
    const tags = document.createElement("span");
    tags.className = "theme-tags";
    tags.textContent = `${theme.category} · ${theme.tags.join(" / ")}`;
    const actions = document.createElement("div");
    actions.className = "theme-actions";

    const apply = document.createElement("button");
    apply.textContent = "应用";
    apply.disabled = !getSetting("security.allowThemeChange");
    apply.addEventListener("click", () => {
      if (!getSetting("security.allowThemeChange")) {
        showError("当前设置禁止更改主题。");
        return;
      }
      setSetting("appearance.theme", theme.id);
      applyTheme(theme.id, true);
      renderThemeMarket();
    });

    const favorite = document.createElement("button");
    const isFavorite = themeFavoriteIds.has(theme.id);
    favorite.textContent = isFavorite ? "★" : "☆";
    if (isFavorite) favorite.classList.add("favorite");
    favorite.addEventListener("click", () => {
      if (themeFavoriteIds.has(theme.id)) themeFavoriteIds.delete(theme.id);
      else themeFavoriteIds.add(theme.id);
      saveThemeFavorites();
      renderThemeMarket();
    });

    actions.append(apply, favorite);
    meta.append(name, tags, actions);
    card.append(preview, meta);
    themeGrid.appendChild(card);
  }
}

function openSettings(tab = "config") {
  settingsPanel.hidden = false;
  switchSettingsTab(tab);
  renderSettings();
  renderThemeMarket();
}

function closeSettings() {
  settingsPanel.hidden = true;
}

function switchSettingsTab(tab) {
  settingsTabConfig.classList.toggle("active", tab === "config");
  settingsTabThemes.classList.toggle("active", tab === "themes");
  settingsConfigView.hidden = tab !== "config";
  themeMarketView.hidden = tab !== "themes";
}

function exportSettingsJson() {
  exportTextFile(
    JSON.stringify({ version: SETTINGS_VERSION, values: settingsValues }, null, 2),
    { extension: "json", filterName: "CSGL 设置" },
  );
}

function importSettingsJson() {
  importTextFile(["json"], (text) => {
    try {
      const data = JSON.parse(text);
      const values = data && data.values ? data.values : data;
      if (!values || typeof values !== "object") {
        throw new Error("设置 JSON 不合法");
      }
      for (const definition of SETTINGS_SCHEMA) {
        if (definition.key in values) {
          settingsValues[definition.key] = values[definition.key];
        }
      }
      saveSettings();
      applyAllSettings();
      initTheme();
      renderSettings();
      renderThemeMarket();
    } catch (error) {
      showError(`设置导入失败：${error.message}`);
    }
  });
}

function exportCurrentTheme() {
  const theme = getTheme(document.documentElement.dataset.theme || "candy");
  exportTextFile(JSON.stringify(theme, null, 2), {
    extension: "json",
    filterName: "CSGL 主题",
  });
}

function importThemeJson() {
  importTextFile(["json"], (text) => {
    try {
      const data = JSON.parse(text);
      if (!data || !data.id || !data.name || !data.colors) {
        throw new Error("主题 JSON 缺少 id/name/colors");
      }
      const missing = REQUIRED_THEME_VARS.filter(
        (variable) => !(variable in data.colors),
      );
      if (missing.length) {
        throw new Error(`主题缺少变量：${missing.join(", ")}`);
      }
      const theme = {
        id: String(data.id),
        name: String(data.name),
        author: String(data.author || "自定义"),
        description: String(data.description || ""),
        category: String(data.category || "自定义"),
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
        colors: { ...BASE_THEME_COLORS, ...data.colors },
      };
      customThemes = customThemes.filter((item) => item.id !== theme.id);
      customThemes.push(theme);
      saveCustomThemes();
      renderThemeSelect();
      renderThemeMarket();
      console.info("[CSGL] 已导入主题", theme.name);
    } catch (error) {
      showError(`主题导入失败：${error.message}`);
    }
  });
}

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
const themeSelect = document.getElementById("theme-select");
const statusZoom = document.getElementById("status-zoom");
const statusSelection = document.getElementById("status-selection");
const statusMode = document.getElementById("status-mode");
const statusDebug = document.getElementById("status-debug");
const appElement = document.getElementById("app");
const settingsPanel = document.getElementById("settings-panel");
const settingsButton = document.getElementById("settings-button");
const settingsClose = document.getElementById("settings-close");
const settingsTabConfig = document.getElementById("settings-tab-config");
const settingsTabThemes = document.getElementById("settings-tab-themes");
const settingsConfigView = document.getElementById("settings-config-view");
const themeMarketView = document.getElementById("theme-market-view");
const settingsSearch = document.getElementById("settings-search");
const settingsLevel = document.getElementById("settings-level");
const settingsGroups = document.getElementById("settings-groups");
const settingsList = document.getElementById("settings-list");
const settingsReset = document.getElementById("settings-reset");
const settingsExport = document.getElementById("settings-export");
const settingsImport = document.getElementById("settings-import");
const themeSearch = document.getElementById("theme-search");
const themeCategory = document.getElementById("theme-category");
const themeGrid = document.getElementById("theme-grid");
const themeImport = document.getElementById("theme-import");
const themeExport = document.getElementById("theme-export");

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
  const gridSize = Number(getSetting("canvas.gridSize")) || GRID_SIZE;
  canvasWrap.style.backgroundSize = `${gridSize * view.scale}px ${gridSize * view.scale}px`;
  canvasWrap.style.backgroundPosition = `${view.x}px ${view.y}px`;
  if (zoomLabel) zoomLabel.textContent = `${Math.round(view.scale * 100)}%`;
  updateStatusBar();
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
      const snapDistance = Number(getSetting("canvas.snapDistance")) || SNAP_DISTANCE;
      if (distance <= snapDistance && (!best || distance < best.distance)) {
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
  const continuous = Boolean(getSetting("canvas.continuousPlacement"));
  cancelPlacement();
  insertNode(type, point.x - size.w / 2, point.y - size.h / 2);
  if (continuous) startPlacement(type);
}

/** 删除指定节点及与其相连的所有边。 */
function deleteNode(nodeId) {
  const index = state.nodes.findIndex((node) => node.id === nodeId);
  if (index < 0) return;
  if (
    getSetting("general.confirmDelete") &&
    !window.confirm(`确定删除节点 ${nodeId}？`)
  ) {
    return;
  }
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
  if (
    getSetting("general.confirmDelete") &&
    !window.confirm("确定删除这条连接线？")
  ) {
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
  if (node.id === selectedId && !debugTrace.length) classes.push("selected");
  if (node.id === errorNodeId) classes.push("error");
  if (
    node.id === debugNodeId &&
    getSetting("runtime.highlightTrace") !== false
  ) {
    classes.push("debug-current");
  }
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
  if (getSetting("canvas.showNodeId") !== false) group.appendChild(idText);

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
  if (summary && getSetting("canvas.showSummary") !== false) {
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
  updateStatusBar();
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
  if (debugTrace.length) invalidateDebug();
  undoStack.push(snapshot);
  if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
  redoStack = [];
  updateHistoryButtons();
}

function invalidateDebug() {
  clearDebugPlay();
  debugTrace = [];
  debugIndex = -1;
  debugNodeId = null;
  updateDebugPanel();
}

function pushHistory() {
  recordSnapshot(snapshotDocument());
}

function restoreSnapshot(snapshot) {
  if (debugTrace.length) invalidateDebug();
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
  if (!debugTrace.length && getSetting("code.clickHighlight") === false) {
    for (const element of codeLineElements) {
      element.classList.remove("highlight-line");
    }
    return;
  }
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
  validationRequest += 1;
  codeModalOpen = true;
  focusDockPanel("code-modal");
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
  const wasOpen = codeModalOpen;
  codeModal.hidden = true;
  codeModalOpen = false;
  codegenResult = null;
  for (const element of codeLineElements) {
    element.classList.remove("highlight-line");
  }
  if (wasOpen) focusDockPanel("panel-output");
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
  updateStatusBar();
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

/** 只校验并生成代码，不执行用户流程。 */
async function validateFlow() {
  if (debugTrace.length) stopDebug();
  const requestId = ++validationRequest;
  errorBox.hidden = true;
  errorBox.textContent = "";
  errorNodeId = null;
  clearErrors();
  focusDockPanel("panel-output");
  outputBox.textContent = "校验中…";
  render();

  let response;
  let data;
  try {
    await ensureSidecar();
    response = await apiFetch("/api/codegen", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(serializeFlow()),
    });
    const text = await response.text();
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      throw new Error(`响应不是合法 JSON（HTTP ${response.status}）`);
    }
  } catch (error) {
    if (requestId !== validationRequest) return;
    console.error("[CSGL] 校验请求失败", error);
    outputBox.textContent = "";
    showError(`校验失败：${error.message}`);
    addErrorEntry({ code: "NETWORK", message: error.message, level: "L4" });
    focusDockPanel("panel-errors");
    return;
  }
  if (requestId !== validationRequest) return;

  if (!response.ok || !data.success) {
    const message = data.error || `校验失败（HTTP ${response.status}）`;
    outputBox.textContent = "";
    showError(message);
    errorNodeId = data.node_id || null;
    addErrorEntry({
      nodeId: data.node_id || "",
      code: response.ok ? "VALIDATE" : `HTTP-${response.status}`,
      message,
      level: data.node_id ? "L1-L2" : "L2",
    });
    render();
    focusDockPanel("panel-errors");
    return;
  }

  codegenResult = buildCodegenModel(data);
  codeModalOpen = true;
  renderCodeLines(codegenResult.code);
  updateCodeHighlight();
  focusDockPanel("code-modal");
  outputBox.textContent = "校验通过：流程可以生成 Python 代码。";
}

async function runFlow() {
  if (debugTrace.length) stopDebug();
  validationRequest += 1;
  console.log("[CSGL] runFlow 开始", { nodes: state.nodes.length });
  errorBox.hidden = true;
  errorBox.textContent = "";
  outputBox.textContent = "运行中…";
  errorNodeId = null;
  clearErrors();
  focusDockPanel("panel-output");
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
        focusDockPanel("panel-output");
        return;
      }
      outputBox.textContent = "";
      showError(data.error || "运行失败");
      errorNodeId = data.node_id || null;
      addErrorEntry({
        nodeId: data.node_id || "",
        code: "RUN",
        message: data.error || "运行失败",
        level: "L1-L3",
      });
      render();
      focusDockPanel("panel-errors");
      return;
    }
  } catch (error) {
    console.error(`[CSGL] 运行失败: ${error.message}`, error);
    outputBox.textContent = "";
    showError(`请求失败：${error.message}`);
    addErrorEntry({
      code: "NETWORK",
      message: error.message,
      level: "L4",
    });
    focusDockPanel("panel-errors");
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
    updateStatusBar();
    return;
  }
  const step = debugTrace[debugIndex];
  const node = getNode(step.node_id);
  debugStatus.textContent = `第 ${debugIndex + 1} / ${debugTrace.length} 步`;
  debugNode.textContent = `${step.node_id} · ${
    node && NODE_TYPES[node.type] ? NODE_TYPES[node.type].label : "未知节点"
  } · 执行到 Python 第 ${step.python_line} 行前`;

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
  updateStatusBar();
}

function ensureNodeVisible(node) {
  if (!node) return;
  const rect = svg.getBoundingClientRect();
  const center = nodeCenter(node);
  const screenX = center.x * view.scale + view.x;
  const screenY = center.y * view.scale + view.y;
  const margin = 80;
  if (
    screenX < margin ||
    screenX > rect.width - margin ||
    screenY < margin ||
    screenY > rect.height - margin
  ) {
    view.x = rect.width / 2 - center.x * view.scale;
    view.y = rect.height / 2 - center.y * view.scale;
    applyView();
  }
}

function showDebugStep(index) {
  if (!debugTrace.length) return;
  debugIndex = Math.max(0, Math.min(index, debugTrace.length - 1));
  debugNodeId = debugTrace[debugIndex].node_id;
  renderCanvas();
  updateDebugPanel();
  updateCodeHighlight();
  if (getSetting("runtime.autoScrollDebug")) {
    ensureNodeVisible(getNode(debugNodeId));
  }
}

function stopDebug() {
  clearDebugPlay();
  debugTrace = [];
  debugIndex = -1;
  debugNodeId = null;
  clearErrors();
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
  }, Number(getSetting("runtime.debugSpeed")) || 500);
}

async function debugRun() {
  stopDebug();
  validationRequest += 1;
  errorBox.hidden = true;
  errorBox.textContent = "";
  errorNodeId = null;
  clearErrors();
  outputBox.textContent = "调试运行中…";
  focusDockPanel("panel-debug");
  const inputValues = [];

  try {
    await ensureSidecar();
    const endpoint = isTauriRuntime() ? "/api/execute" : "/api/run";
    while (true) {
      const payload = {
        ...serializeFlow(),
        input_values: inputValues,
        debug: true,
        max_steps: Number(getSetting("runtime.maxTraceSteps")) || undefined,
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
        addErrorEntry({
          nodeId: data.node_id || "",
          code: "DEBUG",
          message: data.error || "调试运行失败",
          level: "L1-L3",
        });
        if (debugTrace.length) showDebugStep(debugTrace.length - 1);
        else renderCanvas();
        focusDockPanel("panel-errors");
      }
      return;
    }
  } catch (error) {
    console.error("[CSGL] 调试运行失败", error);
    outputBox.textContent = "";
    showError(`调试失败：${error.message}`);
    addErrorEntry({ code: "DEBUG-NETWORK", message: error.message, level: "L4" });
    focusDockPanel("panel-errors");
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
  { extension = "txt", filterName = "CSGL 文本文件", recordFlow = false } = {},
) {
  if (isTauriRuntime()) {
    try {
      const saved = await saveTextFile(contents, {
        defaultName: `flow.${extension}`,
        extensions: [extension],
        filterName,
      });
      if (saved) {
        clearDraft();
        if (recordFlow) recordRecent(`flow.${extension}`);
      }
      return saved;
    } catch (error) {
      console.error("[CSGL] 导出失败", error);
      showError(`导出失败：${error.message}`);
      return false;
    }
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
  clearDraft();
  if (recordFlow) recordRecent(`flow.${extension}`);
  return true;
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
  const extension = getSetting("files.defaultExtension") || "snack";
  await exportTextFile(JSON.stringify(serializeFlow(), null, 2), {
    extension,
    filterName: extension === "txt" ? "CSGL 文本文件" : "CSGL 流程",
    recordFlow: true,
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
      recordRecent(file.name || "导入流程");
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
    recordRecent("导入流程");
  } catch (error) {
    console.error("[CSGL] 导入失败", error);
    showError(`导入失败：${error.message}`);
  }
}

async function exportTxt() {
  await exportTextFile(JSON.stringify(serializeFlow(), null, 2), {
    extension: "txt",
    filterName: "CSGL 文本文件",
    recordFlow: true,
  });
}

function importTxt() {
  importTextFile(["txt", "snack"], (text) => {
    try {
      applySnackData(JSON.parse(text));
      recordRecent("导入文本流程");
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
      recordFlow: true,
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
      recordRecent("导入 Gral 流程");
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
  clearDraft();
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
    const base = event.ctrlKey ? 0.01 : 0.0015;
    const sensitivity =
      base * (Number(getSetting("canvas.zoomSensitivity")) || 1);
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
  if (isCompactLayout()) {
    appElement.classList.remove("palette-open");
    syncPaneToggleState();
  }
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

themeSelect.addEventListener("change", () => {
  setSetting("appearance.theme", themeSelect.value);
});

document.getElementById("snapToggle").addEventListener("change", (event) => {
  setSetting("canvas.snapEnabled", event.target.checked);
});

settingsButton.addEventListener("click", () => {
  if (settingsPanel.hidden) openSettings();
  else closeSettings();
});
settingsClose.addEventListener("click", closeSettings);
settingsTabConfig.addEventListener("click", () => switchSettingsTab("config"));
settingsTabThemes.addEventListener("click", () => switchSettingsTab("themes"));
settingsSearch.addEventListener("input", renderSettings);
settingsLevel.addEventListener("change", renderSettings);
settingsReset.addEventListener("click", () => {
  settingsValues = settingsDefaults();
  saveSettings();
  applyAllSettings();
  initTheme();
  renderSettings();
  renderThemeMarket();
});
settingsExport.addEventListener("click", exportSettingsJson);
settingsImport.addEventListener("click", importSettingsJson);
themeSearch.addEventListener("input", renderThemeMarket);
themeCategory.addEventListener("change", renderThemeMarket);
themeImport.addEventListener("click", importThemeJson);
themeExport.addEventListener("click", exportCurrentTheme);

for (const tab of document.querySelectorAll(".inspector-tab")) {
  tab.addEventListener("click", () => {
    for (const item of document.querySelectorAll(".inspector-tab")) {
      item.classList.toggle("active", item === tab);
    }
    for (const panel of document.querySelectorAll(".inspector-panel")) {
      panel.hidden = panel.id !== tab.dataset.panel;
    }
  });
}

function newCanvas() {
  clearCanvas();
  clearDraft();
  undoStack = [];
  redoStack = [];
  updateHistoryButtons();
  stopDebug();
  view.x = 0;
  view.y = 0;
  view.scale = 1;
  applyView();
}

document.getElementById("new-button").addEventListener("click", newCanvas);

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

document.getElementById("clear-recent-button").addEventListener("click", () => {
  recentDocuments = [];
  saveRecentDocuments();
  renderRecentFiles();
});
document.getElementById("clear-errors-button").addEventListener("click", clearErrors);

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
  if (!aboutModal.hidden) {
    event.preventDefault();
    closeAboutDialog();
    return;
  }
  if (getOpenMenu()) {
    closeAllMenus({ restoreFocus: true });
    return;
  }
  if (placementType) cancelPlacement();
  if (connection) {
    cancelConnection();
    render();
  }
  if (codeModalOpen) closeCodeModal();
  if (!settingsPanel.hidden) closeSettings();
});

/* ---------- v0.6.0 经典 IDE 壳层：菜单、折叠面板与底部停靠 ---------- */

const LAYOUT_STORAGE_KEY = "csgl-layout";
const DEFAULT_DOCK_HEIGHT = 200;
const MIN_DOCK_HEIGHT = 96;
const DOCK_PANEL_IDS = ["panel-output", "panel-errors", "panel-debug"];

const menuBar = document.getElementById("menubar");
const menuEntries = [...menuBar.querySelectorAll(".menu")];
const dockElement = document.getElementById("bottom-dock");
const dockTabs = [...document.querySelectorAll(".dock-tab")];
const dockCollapseButton = document.getElementById("dock-collapse");
const dockResizeHandle = document.getElementById("dock-resize-handle");
const paletteToggleButton = document.getElementById("toggle-palette");
const inspectorToggleButton = document.getElementById("toggle-inspector");
const paletteCollapseButton = document.getElementById("palette-collapse");
const inspectorCollapseButton = document.getElementById("inspector-collapse");
const aboutModal = document.getElementById("about-modal");
const aboutCloseButton = document.getElementById("about-close");
const validateButton = document.getElementById("validate-button");
let aboutReturnFocus = null;

function loadLayoutPreferences() {
  const defaults = {
    dockHeight: DEFAULT_DOCK_HEIGHT,
    dockCollapsed: false,
    paletteCollapsed: false,
    inspectorCollapsed: false,
  };
  try {
    const raw = localStorage.getItem(LAYOUT_STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return defaults;
    const dockHeight = Number(saved.dockHeight);
    return {
      dockHeight: Number.isFinite(dockHeight) ? dockHeight : DEFAULT_DOCK_HEIGHT,
      dockCollapsed: saved.dockCollapsed === true,
      paletteCollapsed: saved.paletteCollapsed === true,
      inspectorCollapsed: saved.inspectorCollapsed === true,
    };
  } catch (error) {
    console.warn("[CSGL] 布局偏好解析失败，使用默认布局", error);
    return defaults;
  }
}

const layoutPrefs = loadLayoutPreferences();

function saveLayoutPreferences() {
  try {
    localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layoutPrefs));
  } catch (error) {
    console.warn("[CSGL] 布局偏好保存失败", error);
  }
}

function clampDockHeight(value) {
  const numeric = Number(value);
  const requested = Number.isFinite(numeric) ? numeric : DEFAULT_DOCK_HEIGHT;
  const workspaceElement = document.getElementById("workspace");
  const workspaceHeight = workspaceElement ? workspaceElement.clientHeight : 0;
  const measuredHeight =
    workspaceHeight > 0 ? workspaceHeight : (window.innerHeight || 768) - 95;
  const maxHeight = Math.max(
    MIN_DOCK_HEIGHT + 48,
    measuredHeight - 27 - 25 - 5 - 140,
  );
  return Math.round(Math.min(Math.max(requested, MIN_DOCK_HEIGHT), maxHeight));
}

function updateDockHeightVariable(value) {
  const height = clampDockHeight(value);
  appElement.style.setProperty("--dock-height", `${height}px`);
  return height;
}

function applyDockHeight(value) {
  layoutPrefs.dockHeight = updateDockHeightVariable(value);
  return layoutPrefs.dockHeight;
}

function setDockCollapsed(collapsed, { persist = true } = {}) {
  layoutPrefs.dockCollapsed = Boolean(collapsed);
  dockElement.classList.toggle("dock-collapsed", layoutPrefs.dockCollapsed);
  dockCollapseButton.setAttribute(
    "aria-expanded",
    String(!layoutPrefs.dockCollapsed),
  );
  dockCollapseButton.textContent = layoutPrefs.dockCollapsed ? "▸" : "▾";
  dockCollapseButton.title = layoutPrefs.dockCollapsed
    ? "展开底部面板"
    : "折叠底部面板";
  dockCollapseButton.setAttribute("aria-label", dockCollapseButton.title);
  if (persist) saveLayoutPreferences();
}

function showDockPanel(panelId) {
  if (panelId === "code-modal" && !codeModalOpen) return;
  for (const id of DOCK_PANEL_IDS) {
    const panel = document.getElementById(id);
    if (panel) panel.hidden = id !== panelId;
  }
  codeModal.hidden = panelId !== "code-modal";
  for (const tab of dockTabs) {
    const active = tab.dataset.dockTarget === panelId;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  }
}

function focusDockPanel(panelId) {
  if (panelId === "code-modal" && !codeModalOpen) return;
  if (panelId !== "code-modal" && codeModalOpen) {
    codeModalOpen = false;
    codegenResult = null;
    for (const element of codeLineElements) {
      element.classList.remove("highlight-line");
    }
  }
  setDockCollapsed(false);
  showDockPanel(panelId);
}

function isCompactLayout() {
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(max-width: 900px)").matches;
  }
  return (window.innerWidth || 1366) <= 900;
}

function syncPaneToggleState() {
  const compact = isCompactLayout();
  const paletteVisible = compact
    ? appElement.classList.contains("palette-open")
    : !appElement.classList.contains("palette-collapsed");
  const inspectorVisible = compact
    ? appElement.classList.contains("inspector-open")
    : !appElement.classList.contains("inspector-collapsed");
  paletteToggleButton.setAttribute("aria-expanded", String(paletteVisible));
  paletteToggleButton.title = paletteVisible ? "隐藏节点库" : "显示节点库";
  inspectorToggleButton.setAttribute(
    "aria-expanded",
    String(inspectorVisible),
  );
  inspectorToggleButton.title = inspectorVisible
    ? "隐藏属性面板"
    : "显示属性面板";
}

function setPaneCollapsed(kind, collapsed, { persist = true } = {}) {
  const isPalette = kind === "palette";
  appElement.classList.toggle(
    isPalette ? "palette-collapsed" : "inspector-collapsed",
    Boolean(collapsed),
  );
  if (isPalette) layoutPrefs.paletteCollapsed = Boolean(collapsed);
  else layoutPrefs.inspectorCollapsed = Boolean(collapsed);
  if (persist) saveLayoutPreferences();
  syncPaneToggleState();
}

function togglePane(kind) {
  if (isCompactLayout()) {
    const openClass = kind === "palette" ? "palette-open" : "inspector-open";
    const otherOpenClass =
      kind === "palette" ? "inspector-open" : "palette-open";
    const willOpen = !appElement.classList.contains(openClass);
    appElement.classList.remove(otherOpenClass);
    appElement.classList.toggle(openClass, willOpen);
    syncPaneToggleState();
    return;
  }
  appElement.classList.remove("palette-open", "inspector-open");
  const collapsedClass =
    kind === "palette" ? "palette-collapsed" : "inspector-collapsed";
  setPaneCollapsed(kind, !appElement.classList.contains(collapsedClass));
}

function collapsePane(kind) {
  if (isCompactLayout()) {
    appElement.classList.remove(
      kind === "palette" ? "palette-open" : "inspector-open",
    );
    syncPaneToggleState();
    return;
  }
  setPaneCollapsed(kind, true);
}

function getMenuTrigger(menu) {
  return menu.querySelector(".menubar-trigger");
}

function getMenuDropdown(menu) {
  return menu.querySelector(".menu-dropdown");
}

function getMenuItems(dropdown) {
  return [...dropdown.querySelectorAll('[role="menuitem"]')].filter(
    (item) => !item.hidden && !item.disabled,
  );
}

function getOpenMenu() {
  return menuEntries.find((menu) => menu.classList.contains("open")) || null;
}

function closeAllMenus({ restoreFocus = false } = {}) {
  let triggerToRestore = null;
  for (const menu of menuEntries) {
    if (menu.classList.contains("open")) {
      triggerToRestore = getMenuTrigger(menu);
      menu.classList.remove("open");
    }
    const dropdown = getMenuDropdown(menu);
    if (dropdown) dropdown.hidden = true;
    const trigger = getMenuTrigger(menu);
    if (trigger) trigger.setAttribute("aria-expanded", "false");
  }
  if (restoreFocus && triggerToRestore) triggerToRestore.focus();
}

function openMenu(menu, { focusFirst = false } = {}) {
  const trigger = getMenuTrigger(menu);
  const dropdown = getMenuDropdown(menu);
  if (!trigger || !dropdown) return;
  closeAllMenus();
  menu.classList.add("open");
  dropdown.hidden = false;
  trigger.setAttribute("aria-expanded", "true");
  if (focusFirst) {
    const first = getMenuItems(dropdown)[0];
    if (first) first.focus();
  }
}

function focusAdjacentMenu(menu, offset, { focusFirst = false } = {}) {
  const index = menuEntries.indexOf(menu);
  if (index < 0) return;
  const nextMenu =
    menuEntries[(index + offset + menuEntries.length) % menuEntries.length];
  openMenu(nextMenu, { focusFirst });
  if (!focusFirst) {
    const nextTrigger = getMenuTrigger(nextMenu);
    if (nextTrigger) nextTrigger.focus();
  }
}

function openAboutDialog() {
  const aboutMode = document.getElementById("about-mode");
  if (aboutMode) {
    aboutMode.textContent = (MODE_META[appMode] || MODE_META.standard).label;
  }
  aboutReturnFocus = document.activeElement;
  aboutModal.hidden = false;
  aboutCloseButton.focus();
}

function closeAboutDialog() {
  if (aboutModal.hidden) return;
  aboutModal.hidden = true;
  if (
    aboutReturnFocus &&
    typeof aboutReturnFocus.focus === "function" &&
    (!document.contains || document.contains(aboutReturnFocus))
  ) {
    aboutReturnFocus.focus();
  }
  aboutReturnFocus = null;
}

function runMenuAction(action) {
  switch (action) {
    case "toggle-palette":
      togglePane("palette");
      break;
    case "toggle-inspector":
      togglePane("inspector");
      break;
    case "toggle-dock":
      setDockCollapsed(!dockElement.classList.contains("dock-collapsed"));
      break;
    case "open-theme-market":
      openSettings("themes");
      break;
    case "show-about":
      openAboutDialog();
      break;
  }
}

for (const menu of menuEntries) {
  const trigger = getMenuTrigger(menu);
  const dropdown = getMenuDropdown(menu);
  if (!trigger || !dropdown) continue;

  trigger.addEventListener("click", (event) => {
    event.stopPropagation();
    if (menu.classList.contains("open")) closeAllMenus();
    else openMenu(menu);
  });

  trigger.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      openMenu(menu, { focusFirst: true });
    } else if (event.key === "Escape" && menu.classList.contains("open")) {
      event.preventDefault();
      event.stopPropagation();
      closeAllMenus({ restoreFocus: true });
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      focusAdjacentMenu(menu, event.key === "ArrowRight" ? 1 : -1);
    }
  });

  menu.addEventListener("mouseenter", () => {
    if (!getOpenMenu() || menu.classList.contains("open")) return;
    openMenu(menu);
  });

  dropdown.addEventListener("click", (event) => {
    const item = event.target.closest('[role="menuitem"]');
    if (!item || !dropdown.contains(item) || item.hidden) return;
    const command = item.getAttribute("data-command");
    const action = item.getAttribute("data-action");
    if (!command && !action) {
      closeAllMenus();
      return;
    }
    event.preventDefault();
    closeAllMenus({ restoreFocus: true });
    if (command) {
      const target = document.getElementById(command);
      if (target) target.click();
    } else {
      runMenuAction(action);
    }
  });

  dropdown.addEventListener("keydown", (event) => {
    const items = getMenuItems(dropdown);
    if (!items.length) return;
    const currentIndex = items.indexOf(document.activeElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const start =
        currentIndex < 0 ? (direction > 0 ? -1 : items.length) : currentIndex;
      items[(start + direction + items.length) % items.length].focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      event.stopPropagation();
      items[event.key === "Home" ? 0 : items.length - 1].focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeAllMenus({ restoreFocus: true });
    } else if (event.key === "Tab") {
      closeAllMenus();
    } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      focusAdjacentMenu(menu, event.key === "ArrowRight" ? 1 : -1, {
        focusFirst: true,
      });
    }
  });
}

document.addEventListener("click", (event) => {
  if (event.target && event.target.closest && event.target.closest("#menubar .menu")) {
    return;
  }
  closeAllMenus();
});

window.addEventListener("blur", () => {
  closeAllMenus();
});

aboutCloseButton.addEventListener("click", closeAboutDialog);
aboutModal.addEventListener("click", (event) => {
  if (event.target === aboutModal) closeAboutDialog();
});

dockCollapseButton.addEventListener("click", () => {
  setDockCollapsed(!dockElement.classList.contains("dock-collapsed"));
});

for (const tab of dockTabs) {
  tab.addEventListener("click", () => {
    const target = tab.dataset.dockTarget;
    if (target === "code-modal") {
      if (!codeModalOpen) openCodeModal();
      else focusDockPanel("code-modal");
    } else {
      focusDockPanel(target);
    }
  });
  tab.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
      return;
    }
    event.preventDefault();
    let index = dockTabs.indexOf(tab);
    if (event.key === "ArrowLeft") index -= 1;
    else if (event.key === "ArrowRight") index += 1;
    else if (event.key === "Home") index = 0;
    else index = dockTabs.length - 1;
    index = (index + dockTabs.length) % dockTabs.length;
    dockTabs[index].focus();
    dockTabs[index].click();
  });
}

dockResizeHandle.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || layoutPrefs.dockCollapsed) return;
  event.preventDefault();
  const startY = event.clientY;
  const startHeight =
    dockElement.getBoundingClientRect().height || layoutPrefs.dockHeight;
  let latestHeight = layoutPrefs.dockHeight;
  const onPointerMove = (moveEvent) => {
    latestHeight = updateDockHeightVariable(
      startHeight + (startY - moveEvent.clientY),
    );
  };
  const finish = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", finish);
    window.removeEventListener("pointercancel", finish);
    window.removeEventListener("blur", finish);
    document.body.classList.remove("dock-resizing");
    layoutPrefs.dockHeight = latestHeight;
    saveLayoutPreferences();
  };
  document.body.classList.add("dock-resizing");
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", finish);
  window.addEventListener("pointercancel", finish);
  window.addEventListener("blur", finish);
});

dockResizeHandle.addEventListener("keydown", (event) => {
  let nextHeight = null;
  if (event.key === "ArrowUp") {
    nextHeight = layoutPrefs.dockHeight + (event.shiftKey ? 40 : 16);
  } else if (event.key === "ArrowDown") {
    nextHeight = layoutPrefs.dockHeight - (event.shiftKey ? 40 : 16);
  } else if (event.key === "Home") {
    nextHeight = MIN_DOCK_HEIGHT;
  } else if (event.key === "End") {
    nextHeight = clampDockHeight(Number.MAX_SAFE_INTEGER);
  }
  if (nextHeight === null) return;
  event.preventDefault();
  applyDockHeight(nextHeight);
  saveLayoutPreferences();
});

dockResizeHandle.addEventListener("dblclick", () => {
  applyDockHeight(DEFAULT_DOCK_HEIGHT);
  saveLayoutPreferences();
});

paletteToggleButton.addEventListener("click", () => togglePane("palette"));
inspectorToggleButton.addEventListener("click", () => togglePane("inspector"));
paletteCollapseButton.addEventListener("click", () => collapsePane("palette"));
inspectorCollapseButton.addEventListener("click", () => collapsePane("inspector"));
validateButton.addEventListener("click", () => {
  validateFlow().catch((error) => {
    console.error("[CSGL] validateFlow 未捕获异常", error);
  });
});

window.addEventListener("resize", () => {
  updateDockHeightVariable(layoutPrefs.dockHeight);
  if (!isCompactLayout()) {
    appElement.classList.remove("palette-open", "inspector-open");
  }
  syncPaneToggleState();
});

paletteToggleButton.setAttribute("aria-controls", "palette");
inspectorToggleButton.setAttribute("aria-controls", "inspector");
appElement.classList.toggle(
  "palette-collapsed",
  Boolean(layoutPrefs.paletteCollapsed),
);
appElement.classList.toggle(
  "inspector-collapsed",
  Boolean(layoutPrefs.inspectorCollapsed),
);
updateDockHeightVariable(layoutPrefs.dockHeight);
setDockCollapsed(Boolean(layoutPrefs.dockCollapsed), { persist: false });
syncPaneToggleState();

registerCoreSettings();
settingsValues = loadSettings();
loadThemeFavorites();
loadCustomThemes();
renderThemeSelect();
applyAllSettings();

updateHistoryButtons();
updateDebugPanel();
loadRecentDocuments();
renderRecentFiles();
appendArrowMarker();
svg.appendChild(viewport);
applyView();
render();

console.info("[CSGL] app.js 已加载", {
  tauri: isTauriRuntime(),
  build: "2026-12-13-sidecar",
});
initMode()
  .then(() => {
    initTheme();
    offerDraftRestore();
  })
  .catch((error) => {
    console.error("[CSGL] 发行模式初始化失败", error);
  });
initSidecar().catch((error) => {
  console.error("[CSGL] Sidecar 初始化失败", error);
  showError(`后台服务启动失败：${error.message || error}`);
});
