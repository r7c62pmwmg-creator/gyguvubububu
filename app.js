(() => {
  "use strict";

  const STORAGE_KEYS = Object.freeze({
    settings: "douyin-pwa.settings.v1",
    logs: "douyin-pwa.logs.v1"
  });
  const DEFAULT_SETTINGS = Object.freeze({
    autoOpen: false,
    diagnosticsEnabled: true,
    logLevel: "normal",
    compactMode: false
  });
  const MAX_LOGS = 300;
  const BRIDGE = Object.freeze({
    protocol: "douyin-pwa-bridge",
    version: 1,
    douyinOrigin: "https://www.douyin.com",
    allowedTypes: new Set(["bridge.hello", "bridge.ready", "page.state", "video.state", "video.error", "route.changed"])
  });

  const $ = (selector) => document.querySelector(selector);
  const safeParse = (value, fallback) => {
    try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
  };

  class LocalStore {
    read(key, fallback) {
      try { return safeParse(localStorage.getItem(key), fallback); }
      catch { return fallback; }
    }
    write(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); return true; }
      catch { return false; }
    }
  }

  class Logger {
    constructor(store) { this.store = store; this.entries = store.read(STORAGE_KEYS.logs, []); }
    log(level, message, details = {}) {
      const settings = this.store.read(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
      if (!settings.diagnosticsEnabled) return;
      if (settings.logLevel === "errors" && level !== "error") return;
      const entry = { at: new Date().toISOString(), level, message, details };
      this.entries = [...this.entries, entry].slice(-MAX_LOGS);
      this.store.write(STORAGE_KEYS.logs, this.entries);
      renderLogs(this.entries);
    }
    clear() { this.entries = []; this.store.write(STORAGE_KEYS.logs, []); renderLogs([]); }
  }

  const store = new LocalStore();
  const logger = new Logger(store);
  let douyinWindow = null;
  let bridgeSessionId = null;
  let bridgeConnected = false;
  let lastBridgeSequence = 0;
  let lastBridgeRenderAt = 0;

  function createSessionId() {
    if (crypto && typeof crypto.randomUUID === "function") return crypto.randomUUID();
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
  function sendBridge(type, payload = {}) {
    if (!douyinWindow || douyinWindow.closed || !bridgeSessionId) {
      logger.log("warn", "bridge_send_skipped", { reason: "no_window_or_session", type });
      return false;
    }
    try {
      douyinWindow.postMessage({
        protocol: BRIDGE.protocol, version: BRIDGE.version, type,
        sessionId: bridgeSessionId, sequence: 0, timestamp: new Date().toISOString(), payload
      }, BRIDGE.douyinOrigin);
      return true;
    } catch (error) {
      logger.log("error", "bridge_send_failed", { message: error.message, type });
      return false;
    }
  }
  function launchDouyin() {
    bridgeSessionId = createSessionId();
    lastBridgeSequence = 0;
    bridgeConnected = false;
    // Do not use noopener: the opener relationship is the transport.
    douyinWindow = window.open(BRIDGE.douyinOrigin + "/", "douyin-pwa-target");
    if (!douyinWindow) {
      logger.log("error", "bridge_window_open_blocked");
      $("#bridge-status").textContent = "窗口未打开";
      return;
    }
    const hello = () => {
      if (!douyinWindow || douyinWindow.closed || bridgeConnected) return;
      try {
        douyinWindow.postMessage({
          protocol: BRIDGE.protocol, version: BRIDGE.version, type: "bridge.hello",
          sessionId: bridgeSessionId, sequence: 0, timestamp: new Date().toISOString(), payload: { appVersion: "0.2.0" }
        }, BRIDGE.douyinOrigin);
      } catch (_) {}
    };
    hello();
    // Bounded retry while the new document and userscript initialize.
    let attempts = 0;
    const retry = window.setInterval(() => {
      attempts += 1;
      if (bridgeConnected || attempts >= 12 || !douyinWindow || douyinWindow.closed) {
        window.clearInterval(retry);
        if (!bridgeConnected) logger.log("warn", "bridge_handshake_timeout", { attempts });
        return;
      }
      hello();
    }, 1000);
    logger.log("info", "douyin_window_opened", { origin: BRIDGE.douyinOrigin });
  }
  function validateBridgeMessage(event) {
    const data = event.data;
    if (event.origin !== BRIDGE.douyinOrigin) return { ok: false, reason: "origin" };
    if (!douyinWindow || event.source !== douyinWindow) return { ok: false, reason: "source" };
    if (!data || typeof data !== "object" || data.protocol !== BRIDGE.protocol || data.version !== BRIDGE.version) return { ok: false, reason: "protocol" };
    if (!BRIDGE.allowedTypes.has(data.type)) return { ok: false, reason: "type" };
    if (data.type !== "bridge.hello" && data.sessionId !== bridgeSessionId) return { ok: false, reason: "session" };
    if (!Number.isInteger(data.sequence) || data.sequence < 0) return { ok: false, reason: "sequence" };
    if (data.sequence > 0 && data.sequence <= lastBridgeSequence) return { ok: false, reason: "replay" };
    if (data.sequence > 0) lastBridgeSequence = data.sequence;
    return { ok: true, data };
  }
  function onBridgeMessage(event) {
    const result = validateBridgeMessage(event);
    if (!result.ok) return;
    const { data } = result;
    if (data.type === "bridge.hello") {
      // A hello is accepted only from the exact opened window.
      sendBridge("bridge.hello", { appVersion: "0.2.0" });
      return;
    }
    if (data.type === "bridge.ready") {
      bridgeConnected = true;
      $("#bridge-status").textContent = "已连接";
      $("#bridge-detail").textContent = [
        "bridge: connected", "protocol: " + BRIDGE.protocol + " / v" + BRIDGE.version,
        "adapter: " + String(data.payload?.adapterVersion || "unknown"),
        "capabilities: " + (Array.isArray(data.payload?.capabilities) ? data.payload.capabilities.join(", ") : "unknown"),
        "route: " + String(data.payload?.path || "/")
      ].join("\n");
      logger.log("info", "bridge_connected", { adapterVersion: data.payload?.adapterVersion, capabilities: data.payload?.capabilities });
      runDiagnostics(false);
      return;
    }
    const now = Date.now();
    if (now - lastBridgeRenderAt < 100) return;
    lastBridgeRenderAt = now;
    if (data.type === "video.state" || data.type === "video.error") {
      logger.log(data.type === "video.error" ? "error" : "info", data.type, data.payload);
    } else {
      logger.log("info", data.type, data.payload);
    }
    $("#bridge-detail").textContent = [
      "bridge: connected", "last message: " + data.type,
      "sequence: " + data.sequence, "timestamp: " + data.timestamp,
      "payload: " + JSON.stringify(data.payload || {})
    ].join("\n");
  }

  function getSettings() {
    return { ...DEFAULT_SETTINGS, ...store.read(STORAGE_KEYS.settings, {}) };
  }
  function saveSettings(settings) {
    const ok = store.write(STORAGE_KEYS.settings, settings);
    $("#storage-status").textContent = ok ? "可用" : "不可用";
    logger.log(ok ? "info" : "error", ok ? "settings_saved" : "settings_save_failed");
  }
  function renderSettings() {
    const s = getSettings();
    $("#auto-open").checked = s.autoOpen;
    $("#diagnostics-enabled").checked = s.diagnosticsEnabled;
    $("#log-level").value = s.logLevel;
    $("#compact-mode").checked = s.compactMode;
    document.body.classList.toggle("compact", s.compactMode);
  }
  function bindSettings() {
    const controls = ["auto-open", "diagnostics-enabled", "log-level", "compact-mode"];
    controls.forEach(id => {
      $("#" + id).addEventListener("change", () => {
        const next = {
          autoOpen: $("#auto-open").checked,
          diagnosticsEnabled: $("#diagnostics-enabled").checked,
          logLevel: $("#log-level").value,
          compactMode: $("#compact-mode").checked
        };
        saveSettings(next);
        document.body.classList.toggle("compact", next.compactMode);
      });
    });
    $("#reset-settings").addEventListener("click", () => {
      store.write(STORAGE_KEYS.settings, DEFAULT_SETTINGS);
      renderSettings();
      logger.log("info", "settings_reset");
    });
  }

  function isStandalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }
  function diagnosticRows() {
    const secure = window.isSecureContext;
    const storage = (() => { try { const k = "__probe"; localStorage.setItem(k, "1"); localStorage.removeItem(k); return true; } catch { return false; } })();
    const sw = "serviceWorker" in navigator;
    const standalone = isStandalone();
    const bridge = bridgeConnected;
    return [
      { name: "独立 Web App 模式", ok: standalone, detail: standalone ? "当前由主屏幕启动" : "当前不是独立模式；请从主屏幕图标启动", level: standalone ? "ok" : "warn" },
      { name: "安全上下文 HTTPS", ok: secure, detail: secure ? "满足 PWA 基础安全要求" : "部署地址必须使用 HTTPS", level: secure ? "ok" : "bad" },
      { name: "本地存储", ok: storage, detail: storage ? "设置与日志可写入" : "浏览器存储不可用", level: storage ? "ok" : "bad" },
      { name: "Service Worker API", ok: sw, detail: sw ? "浏览器支持离线缓存 API" : "当前环境不支持 Service Worker", level: sw ? "ok" : "warn" },
      { name: "抖音脚本桥接", ok: bridge, detail: bridge ? "检测到桥接版本 " + window.DouyinBridge.version : "未连接；本工作台不能跨域读取抖音播放器", level: bridge ? "ok" : "warn" }
    ];
  }
  function runDiagnostics(emitLog = true) {
    const rows = diagnosticRows();
    $("#diagnostic-results").innerHTML = rows.map(row =>
      `<div class="diagnostic-item"><div><b>${escapeHtml(row.name)}</b><small>${escapeHtml(row.detail)}</small></div><strong class="${row.level}">${row.ok ? "通过" : "待处理"}</strong></div>`
    ).join("");
    $("#display-mode").textContent = isStandalone() ? "独立模式" : "浏览器模式";
    $("#storage-status").textContent = rows[2].ok ? "可用" : "不可用";
    $("#bridge-status").textContent = rows[4].ok ? "已连接" : "未连接";
    $("#app-status").textContent = isStandalone() ? "主屏幕模式" : "浏览器预览";
    $("#bridge-detail").textContent = [
      "bridge: " + (rows[4].ok ? "connected" : "waiting"),
      "origin: https://www.douyin.com",
      "transport: adapter not installed",
      "note: cross-origin page access is intentionally not attempted"
    ].join("\n");
    if (emitLog) logger.log("info", "diagnostics_completed", { checks: rows.length, standalone: isStandalone(), bridge });
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[c]);
  }
  function renderLogs(entries) {
    const root = $("#log-list");
    if (!entries.length) { root.innerHTML = '<p class="empty-state">暂无日志</p>'; return; }
    root.innerHTML = [...entries].reverse().map(entry =>
      `<article class="log-entry ${entry.level === "error" ? "error" : ""}"><time>${escapeHtml(new Date(entry.at).toLocaleString())}</time><b>${escapeHtml(entry.level.toUpperCase())}</b><div>${escapeHtml(entry.message)}</div><small>${escapeHtml(JSON.stringify(entry.details || {}))}</small></article>`
    ).join("");
  }
  function exportLogs() {
    const payload = { exportedAt: new Date().toISOString(), appVersion: "0.1.0", settings: getSettings(), logs: logger.entries };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "douyin-pwa-diagnostics.json"; a.click();
    URL.revokeObjectURL(url);
    logger.log("info", "logs_exported");
  }
  function bindNavigation() {
    document.querySelectorAll(".tab").forEach(tab => tab.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach(x => x.classList.toggle("active", x === tab));
      document.querySelectorAll(".view").forEach(view => view.classList.toggle("active", view.id === "view-" + tab.dataset.tab));
    }));
  }
  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("./sw.js").then(() => logger.log("info", "service_worker_registered"))
      .catch(error => logger.log("error", "service_worker_registration_failed", { message: error.message }));
  }
  function init() {
    renderSettings();
    renderLogs(logger.entries);
    bindSettings();
    bindNavigation();
    $("#run-diagnostics").addEventListener("click", () => runDiagnostics());
    $("#launch-douyin").addEventListener("click", launchDouyin);
    $("#send-ping").addEventListener("click", () => {
      if (sendBridge("diagnostic.ping")) logger.log("info", "bridge_ping_sent");
    });
    window.addEventListener("message", onBridgeMessage);
    $("#refresh-status").addEventListener("click", runDiagnostics);
    $("#export-logs").addEventListener("click", exportLogs);
    $("#clear-logs").addEventListener("click", () => logger.clear());
    runDiagnostics();
    registerServiceWorker();
    if (getSettings().autoOpen) window.open("https://www.douyin.com/", "_blank", "noopener");
    logger.log("info", "app_initialized", { standalone: isStandalone() });
  }

  window.addEventListener("error", event => logger.log("error", "window_error", { message: event.message }));
  window.addEventListener("unhandledrejection", event => logger.log("error", "unhandled_rejection", { reason: String(event.reason) }));
  document.addEventListener("DOMContentLoaded", init);
})();