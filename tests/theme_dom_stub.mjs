// Runtime DOM-stub checks for theme switching and settings persistence.
// No third-party packages: the real theme/settings functions are sliced out of
// backend/web/app.js and run against a minimal browser-like sandbox in Node.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const APP = fs.readFileSync(path.join(ROOT, "backend", "web", "app.js"), "utf8");
const REQUIRED_THEME_VARS = [
  "--bg", "--panel-bg", "--text", "--muted", "--border", "--grid",
  "--node-bg", "--node-text", "--node-border", "--node-selected",
  "--edge", "--edge-selected", "--error", "--debug", "--success",
  "--code-bg", "--code-text", "--code-highlight", "--accent",
];
const MODES = ["standard", "edu", "experimental"];

function sliceSource(startMarker, endMarker) {
  const start = APP.indexOf(startMarker);
  const end = APP.indexOf(endMarker, start);
  assert.ok(start >= 0, `missing source marker: ${startMarker}`);
  assert.ok(end > start, `missing end marker: ${endMarker}`);
  return APP.slice(start, end);
}

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map); },
  };
}

function createThemeSandbox({ storage = makeStorage(), appMode = "standard", initialSettings = {} } = {}) {
  const variables = new Map();
  const documentElement = {
    dataset: {},
    style: {
      setProperty(name, value) { variables.set(name, String(value)); },
      getPropertyValue(name) { return variables.get(name) || ""; },
    },
  };
  const context = {
    console: { warn() {}, log() {} },
    localStorage: storage,
    settingsValues: { ...initialSettings },
    customThemes: [],
    appMode,
    themeSelect: { value: "" },
    document: { documentElement },
    saveCalls: 0,
    marketRenderCalls: 0,
    saveSettings() { context.saveCalls += 1; },
    renderThemeMarket() { context.marketRenderCalls += 1; },
    THEME_ALIASES: {
      "--bg": "--canvas", "--panel-bg": "--panel", "--node-bg": "--node-fill",
      "--node-border": "--node-stroke", "--node-selected": "--selection",
      "--edge-selected": "--selection", "--code-highlight": "--highlight-line",
    },
  };
  vm.createContext(context);
  const source = sliceSource("const BASE_THEME_COLORS = {", "function updateStatusBar() {");
  vm.runInContext(
    `${source}\n;globalThis.__themeApi = { THEME_LIBRARY, DEFAULT_THEME, getTheme, deriveThemeColors, applyTheme, initTheme };`,
    context,
    { filename: "csgl-theme-block.js" },
  );
  return { context, api: context.__themeApi, documentElement, variables, storage };
}

function createSettingsSandbox(storage = makeStorage()) {
  const warnings = [];
  const context = {
    console: { warn(message) { warnings.push(String(message)); }, log() {} },
    localStorage: storage,
    settingsValues: {},
  };
  vm.createContext(context);
  const source = sliceSource("const SETTINGS_STORAGE_KEY = \"csgl-settings\";", "function settingRequirementMet(definition) {");
  vm.runInContext(
    `${source}\n;globalThis.__settingsApi = { SETTINGS_SCHEMA, SETTINGS_VERSION, registerSetting, settingsDefaults, loadSettings, saveSettings, getSetting, setSetting, applyAllSettings };`,
    context,
    { filename: "csgl-settings-block.js" },
  );
  return { context, api: context.__settingsApi, storage, warnings };
}

function testDefaultsInEveryMode() {
  for (const appMode of MODES) {
    const { context, api, documentElement, variables } = createThemeSandbox({ appMode });
    api.initTheme();
    assert.equal(documentElement.dataset.theme, "devcpp", `${appMode}: default theme`);
    assert.equal(context.settingsValues["appearance.theme"], "devcpp", `${appMode}: resolved default`);
    assert.equal(context.themeSelect.value, "devcpp", `${appMode}: selector mirrors theme`);
    assert.equal(variables.get("--panel-bg"), "#f0f0f0");
    assert.equal(variables.get("--panel"), "#f0f0f0", "legacy alias follows the theme");
    assert.equal(variables.get("--code-bg"), "#ffffff");
    assert.equal(context.saveCalls, 1, "resolved default is written to settings");
    assert.equal(context.marketRenderCalls, 1, "theme market is refreshed");
  }
  assert.deepEqual(JSON.parse(JSON.stringify(createThemeSandbox().api.DEFAULT_THEME)), {
    standard: "devcpp", edu: "devcpp", experimental: "devcpp",
  });
}

function testThemeSwitchAndPersistence() {
  const storage = makeStorage();
  const first = createThemeSandbox({ storage });
  first.api.initTheme();
  first.api.applyTheme("dark", true);
  assert.equal(first.documentElement.dataset.theme, "dark");
  assert.equal(storage.getItem("csgl-theme"), "dark", "manual choice is persisted");
  assert.equal(first.variables.get("--panel-bg"), "#161d24", "CSS variable switches with the theme");

  // A new page with the same localStorage loads the manual choice.
  const reloaded = createThemeSandbox({ storage });
  reloaded.api.initTheme();
  assert.equal(reloaded.documentElement.dataset.theme, "dark");

  // The user's explicit choice wins over the version default.
  const withSettings = createThemeSandbox({
    storage: makeStorage({ "csgl-theme": "solarized" }),
    initialSettings: { "appearance.theme": "devcpp" },
  });
  withSettings.api.initTheme();
  assert.equal(withSettings.documentElement.dataset.theme, "solarized");

  const fallback = createThemeSandbox();
  fallback.api.applyTheme("not-a-theme", true);
  assert.equal(fallback.documentElement.dataset.theme, "devcpp", "unknown themes fall back to devcpp");
  assert.equal(fallback.api.DEFAULT_THEME.edu, "devcpp");
  assert.equal(fallback.api.DEFAULT_THEME.standard, "devcpp");
  assert.equal(fallback.api.DEFAULT_THEME.experimental, "devcpp");
}

function testThemeCatalogAndVariables() {
  const { api } = createThemeSandbox();
  assert.equal(api.THEME_LIBRARY[0].id, "devcpp");
  assert.ok(api.THEME_LIBRARY.length >= 14, "existing theme market is preserved");
  const ids = new Set(api.THEME_LIBRARY.map((theme) => theme.id));
  for (const id of ["devcpp", "classroom", "dark", "high-contrast", "candy", "solarized", "nord", "paper"]) {
    assert.ok(ids.has(id), `theme retained: ${id}`);
  }
  for (const theme of api.THEME_LIBRARY) {
    for (const variable of REQUIRED_THEME_VARS) {
      assert.ok(theme.colors[variable], `${theme.id} missing ${variable}`);
    }
    const derived = api.deriveThemeColors(theme);
    for (const variable of REQUIRED_THEME_VARS) {
      assert.ok(variable in derived, `${theme.id} derived map missing ${variable}`);
    }
  }
}

function testSettingsRoundTrip() {
  const storage = makeStorage();
  const { context, api } = createSettingsSandbox(storage);
  const applied = [];
  api.registerSetting({ key: "appearance.fontSize", defaultValue: 14, apply: (value) => applied.push(value) });
  api.registerSetting({ key: "appearance.theme", defaultValue: "devcpp" });
  api.registerSetting({ key: "appearance.fontFamily", defaultValue: "system" });

  api.setSetting("appearance.fontSize", 18);
  api.setSetting("appearance.fontFamily", "mono");
  assert.deepEqual(applied, [18], "setSetting invokes the schema apply hook");
  const saved = JSON.parse(storage.getItem("csgl-settings"));
  assert.equal(saved.version, api.SETTINGS_VERSION);
  assert.equal(saved.values["appearance.fontSize"], 18);
  assert.equal(saved.values["appearance.fontFamily"], "mono");

  // Simulate a reload: settingsValues is rebuilt from loadSettings().
  context.settingsValues = api.loadSettings();
  assert.equal(api.getSetting("appearance.fontSize"), 18);
  assert.equal(api.getSetting("appearance.fontFamily"), "mono");
  assert.equal(api.getSetting("appearance.theme"), "devcpp");
  assert.equal(api.getSetting("missing.key"), undefined);

  api.setSetting("appearance.fontFamily", "system", { persist: false, apply: false });
  assert.equal(JSON.parse(storage.getItem("csgl-settings")).values["appearance.fontFamily"], "mono");
  assert.deepEqual(applied, [18]);
  assert.equal(api.getSetting("appearance.fontFamily"), "system", "in-memory value still changes");
}

function testSettingsCorruptionAndVersionFallback() {
  const corrupted = createSettingsSandbox(makeStorage({ "csgl-settings": "{broken" }));
  corrupted.api.registerSetting({ key: "a", defaultValue: 1 });
  assert.deepEqual({ ...corrupted.api.loadSettings() }, { a: 1 });
  assert.equal(corrupted.warnings.length, 1, "malformed settings warn and fall back to defaults");

  const stale = createSettingsSandbox(makeStorage({
    "csgl-settings": JSON.stringify({ version: 999, values: { a: 9 } }),
  }));
  stale.api.registerSetting({ key: "a", defaultValue: 1 });
  assert.deepEqual({ ...stale.api.loadSettings() }, { a: 1 }, "unknown settings versions use defaults");
}

function run() {
  const tests = [
    testDefaultsInEveryMode,
    testThemeSwitchAndPersistence,
    testThemeCatalogAndVariables,
    testSettingsRoundTrip,
    testSettingsCorruptionAndVersionFallback,
  ];
  for (const test of tests) {
    test();
    console.log(`PASS ${test.name}`);
  }
  console.log(`${tests.length} 个 DOM stub 运行时用例全部通过`);
}

run();
