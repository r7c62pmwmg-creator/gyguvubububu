// ==UserScript==
// @name         Douyin PWA Bridge Adapter
// @namespace    https://example.invalid/douyin-pwa
// @version      0.1.0
// @description  Sends minimal playback diagnostics from douyin.com to the PWA opener.
// @match        https://www.douyin.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(() => {
  "use strict";

  const PROTOCOL = "douyin-pwa-bridge";
  const VERSION = 1;
  const APP_ORIGIN = "https://r7c62pmwmg-creator.github.io";
  const MAX_PER_MINUTE = 120;
  const SESSION_KEY = "__douyinPwaBridgeSession";
  const allowedKinds = new Set([
    "bridge.hello", "bridge.ready", "page.state", "video.state",
    "video.error", "route.changed", "diagnostic.ping"
  ]);

  let sessionId = null;
  let sequence = 0;
  let lastRoute = location.pathname;
  let lastVideo = null;
  let sentInWindow = 0;
  let windowStartedAt = Date.now();

  const now = () => new Date().toISOString();
  const makeId = () => {
    try { return crypto.randomUUID(); }
    catch { return `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
  };

  function envelope(type, payload = {}) {
    if (!allowedKinds.has(type)) return null;
    return {
      protocol: PROTOCOL,
      version: VERSION,
      type,
      sessionId,
      sequence: ++sequence,
      timestamp: now(),
      payload
    };
  }

  function canSend() {
    const t = Date.now();
    if (t - windowStartedAt >= 60000) {
      windowStartedAt = t;
      sentInWindow = 0;
    }
    if (sentInWindow >= MAX_PER_MINUTE) return false;
    sentInWindow += 1;
    return true;
  }

  function send(type, payload) {
    if (!window.opener || window.opener.closed || !canSend()) return false;
    const message = envelope(type, payload);
    if (!message) return false;
    try {
      window.opener.postMessage(message, APP_ORIGIN);
      return true;
    } catch (_) {
      return false;
    }
  }

  function safeVideoSnapshot(video) {
    if (!video) return null;
    const src = video.currentSrc || video.src || "";
    let host = "";
    try { host = src ? new URL(src, location.href).hostname : ""; } catch (_) {}
    return {
      paused: Boolean(video.paused),
      ended: Boolean(video.ended),
      muted: Boolean(video.muted),
      readyState: Number(video.readyState),
      networkState: Number(video.networkState),
      currentTime: Number.isFinite(video.currentTime) ? Math.round(video.currentTime * 10) / 10 : null,
      duration: Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : null,
      playbackRate: Number(video.playbackRate) || 1,
      videoWidth: Number(video.videoWidth) || 0,
      videoHeight: Number(video.videoHeight) || 0,
      sourceHost: host
    };
  }

  function bindVideo(video) {
    if (!video || video === lastVideo) return;
    if (lastVideo) {
      lastVideo.removeEventListener("playing", onVideoEvent);
      lastVideo.removeEventListener("pause", onVideoEvent);
      lastVideo.removeEventListener("waiting", onVideoEvent);
      lastVideo.removeEventListener("ended", onVideoEvent);
      lastVideo.removeEventListener("error", onVideoEvent);
      lastVideo.removeEventListener("loadedmetadata", onVideoEvent);
    }
    lastVideo = video;
    ["playing", "pause", "waiting", "ended", "error", "loadedmetadata"].forEach(type => {
      video.addEventListener(type, onVideoEvent, { passive: true });
    });
    send("video.state", { event: "attached", video: safeVideoSnapshot(video) });
  }

  function onVideoEvent(event) {
    const type = event.type === "error" ? "video.error" : "video.state";
    send(type, { event: event.type, video: safeVideoSnapshot(event.currentTarget) });
  }

  function scan() {
    const video = document.querySelector("video");
    if (video) bindVideo(video);
    if (location.pathname !== lastRoute) {
      lastRoute = location.pathname;
      send("route.changed", { path: lastRoute });
    }
  }

  function onMessage(event) {
    if (event.source !== window.opener || event.origin !== APP_ORIGIN) return;
    const data = event.data;
    if (!data || data.protocol !== PROTOCOL || data.version !== VERSION) return;
    if (data.type === "bridge.hello" && typeof data.sessionId === "string") {
      sessionId = data.sessionId;
      send("bridge.ready", {
        adapterVersion: "0.1.0",
        capabilities: ["page.state", "video.state", "video.error", "route.changed"],
        path: location.pathname
      });
    } else if (data.type === "diagnostic.ping") {
      send("page.state", {
        path: location.pathname,
        title: document.title,
        visibility: document.visibilityState,
        hasVideo: Boolean(document.querySelector("video"))
      });
    }
  }

  window.addEventListener("message", onMessage);
  const session = makeId();
  try { sessionStorage.setItem(SESSION_KEY, session); } catch (_) {}
  send("bridge.hello", { adapterVersion: "0.1.0", path: location.pathname });
  document.addEventListener("DOMContentLoaded", scan, { once: true });
  const observer = new MutationObserver(() => scan());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener("visibilitychange", () => {
    send("page.state", { visibility: document.visibilityState, path: location.pathname });
  });
  setInterval(scan, 2500);
})();