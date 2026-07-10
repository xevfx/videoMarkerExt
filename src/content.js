(() => {
  const STORAGE_KEY = "yt_video_markers_v1";
  const STORAGE_BACKUP_KEY = "yt_video_markers_backup_v1";
  const CONTINUE_LATER_ID = "continue-later";

  const state = {
    videoId: null,
    video: null,
    player: null,
    progressContainer: null,
    dotsLayer: null,
    controlsHost: null,
    markers: [],
    lastUrl: location.href,
    ready: false,
    initToken: 0,
    renderTimer: null,
    boundVideo: null,
    invalidContextNotified: false
  };

  function log(...args) {
    console.log("[YT Markers]", ...args);
  }

  function isContextInvalidatedError(error) {
    const message = error && (error.message || String(error));
    return typeof message === "string" && message.toLowerCase().includes("extension context invalidated");
  }

  function handleAsyncError(error) {
    if (isContextInvalidatedError(error)) {
      if (!state.invalidContextNotified) {
        state.invalidContextNotified = true;
        log("Extension was reloaded. Refresh this tab once to reattach controls.");
      }
      return;
    }
    console.error("[YT Markers]", error);
  }

  function getChromeApi() {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      return chrome;
    }
    return null;
  }

  function getBrowserApi() {
    if (typeof browser !== "undefined" && browser.storage && browser.storage.local) {
      return browser;
    }
    return null;
  }

  function getVideoIdFromUrl(url) {
    try {
      const parsed = new URL(url);
      const host = parsed.hostname;
      const isYouTubeHost = host === "www.youtube.com" || host === "youtube.com" || host === "m.youtube.com";
      if (!isYouTubeHost) {
        return null;
      }
      if (parsed.pathname === "/watch") {
        return parsed.searchParams.get("v");
      }
      return null;
    } catch (_err) {
      return null;
    }
  }

  function formatTime(secondsRaw) {
    const seconds = Math.max(0, Math.floor(secondsRaw));
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = seconds % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
    }
    return `${m}:${String(s).padStart(2, "0")}`;
  }

  function getCurrentVideoTitle() {
    const titleEl = document.querySelector("ytd-watch-metadata h1 yt-formatted-string");
    const titleFromPage = titleEl && titleEl.textContent ? titleEl.textContent.trim() : "";
    if (titleFromPage) {
      return titleFromPage;
    }

    const metaTitle = document.querySelector('meta[property="og:title"]');
    const titleFromMeta = metaTitle && metaTitle.content ? metaTitle.content.trim() : "";
    if (titleFromMeta) {
      return titleFromMeta;
    }

    return document.title.replace(/\s*-\s*YouTube\s*$/i, "").trim();
  }

  function normalizeStore(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {};
    }
    return value;
  }

  function readLegacyLocalBackupStore() {
    try {
      const raw = window.localStorage.getItem(STORAGE_BACKUP_KEY);
      if (!raw) {
        return {};
      }
      const parsed = JSON.parse(raw);
      return normalizeStore(parsed);
    } catch (error) {
      handleAsyncError(error);
      return {};
    }
  }

  function clearLegacyLocalBackupStore() {
    try {
      window.localStorage.removeItem(STORAGE_BACKUP_KEY);
    } catch (error) {
      handleAsyncError(error);
    }
  }

  function getNewestMarkerTimestamp(markers) {
    if (!Array.isArray(markers) || markers.length === 0) {
      return 0;
    }
    let newest = 0;
    for (const marker of markers) {
      if (Number.isFinite(marker && marker.createdAt)) {
        newest = Math.max(newest, marker.createdAt);
      }
    }
    return newest;
  }

  function mergeStoreData(extensionData, backupData) {
    const ext = normalizeStore(extensionData);
    const backup = normalizeStore(backupData);
    const merged = { ...backup, ...ext };
    const keys = new Set([...Object.keys(ext), ...Object.keys(backup)]);

    for (const key of keys) {
      const extMarkers = ext[key];
      const backupMarkers = backup[key];
      const hasExt = Array.isArray(extMarkers);
      const hasBackup = Array.isArray(backupMarkers);

      if (hasExt && hasBackup) {
        const extNewest = getNewestMarkerTimestamp(extMarkers);
        const backupNewest = getNewestMarkerTimestamp(backupMarkers);
        merged[key] = backupNewest > extNewest ? backupMarkers : extMarkers;
      } else if (hasBackup && !hasExt) {
        merged[key] = backupMarkers;
      } else if (hasExt) {
        merged[key] = extMarkers;
      }
    }

    return merged;
  }

  function sameStore(a, b) {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch (_error) {
      return false;
    }
  }

  async function readExtensionStoreByKey(storageKey) {
    try {
      const chromeApi = getChromeApi();
      if (chromeApi) {
        return new Promise((resolve) => {
          try {
            chromeApi.storage.local.get([storageKey], (result) => {
              const lastError = chromeApi.runtime && chromeApi.runtime.lastError;
              if (lastError) {
                handleAsyncError(lastError);
                resolve({ data: {}, available: false });
                return;
              }
              resolve({ data: normalizeStore(result && result[storageKey]), available: true });
            });
          } catch (error) {
            handleAsyncError(error);
            resolve({ data: {}, available: false });
          }
        });
      }

      const browserApi = getBrowserApi();
      if (browserApi) {
        const result = await browserApi.storage.local.get(storageKey);
        return { data: normalizeStore(result[storageKey]), available: true };
      }
    } catch (error) {
      handleAsyncError(error);
    }

    return { data: {}, available: false };
  }

  async function writeExtensionStoreByKey(storageKey, data) {
    try {
      const normalized = normalizeStore(data);
      const chromeApi = getChromeApi();
      if (chromeApi) {
        return new Promise((resolve) => {
          try {
            chromeApi.storage.local.set({ [storageKey]: normalized }, () => {
              const lastError = chromeApi.runtime && chromeApi.runtime.lastError;
              if (lastError) {
                handleAsyncError(lastError);
                resolve(false);
                return;
              }
              resolve(true);
            });
          } catch (error) {
            handleAsyncError(error);
            resolve(false);
          }
        });
      }

      const browserApi = getBrowserApi();
      if (browserApi) {
        await browserApi.storage.local.set({ [storageKey]: normalized });
        return true;
      }
    } catch (error) {
      handleAsyncError(error);
    }

    return false;
  }

  async function readBackupStore() {
    const backupResult = await readExtensionStoreByKey(STORAGE_BACKUP_KEY);
    const legacyBackup = readLegacyLocalBackupStore();
    const mergedBackup = mergeStoreData(backupResult.data, legacyBackup);

    if (backupResult.available && !sameStore(mergedBackup, backupResult.data)) {
      await writeExtensionStoreByKey(STORAGE_BACKUP_KEY, mergedBackup);
    }
    if (Object.keys(legacyBackup).length > 0) {
      clearLegacyLocalBackupStore();
    }

    return mergedBackup;
  }

  async function writeBackupStore(data) {
    await writeExtensionStoreByKey(STORAGE_BACKUP_KEY, data);
  }

  async function readStore() {
    const extensionResult = await readExtensionStoreByKey(STORAGE_KEY);
    const backupData = await readBackupStore();
    const merged = mergeStoreData(extensionResult.data, backupData);

    if (!sameStore(merged, backupData)) {
      await writeBackupStore(merged);
    }
    if (extensionResult.available && !sameStore(merged, extensionResult.data)) {
      await writeExtensionStoreByKey(STORAGE_KEY, merged);
    }

    return merged;
  }

  async function writeStore(data) {
    await writeBackupStore(data);
    await writeExtensionStoreByKey(STORAGE_KEY, data);
  }

  function normalizeMarkers(rawMarkers) {
    if (!Array.isArray(rawMarkers)) {
      return [];
    }

    return rawMarkers
      .filter((item) => Number.isFinite(item.seconds) && typeof item.label === "string")
      .map((item) => ({
        id: item.id || crypto.randomUUID(),
        seconds: Math.max(0, Math.floor(item.seconds)),
        label: item.label.trim() || "Marker",
        videoTitle: typeof item.videoTitle === "string" ? item.videoTitle.trim() : "",
        createdAt: Number.isFinite(item.createdAt) ? item.createdAt : Date.now()
      }))
      .sort((a, b) => a.seconds - b.seconds);
  }

  async function loadMarkers(videoId) {
    const store = await readStore();
    const raw = Array.isArray(store[videoId]) ? store[videoId] : [];
    const videoTitle = getCurrentVideoTitle();
    return normalizeMarkers(raw).map((marker) => ({
      ...marker,
      videoTitle: marker.videoTitle || videoTitle
    }));
  }

  async function saveMarkers(videoId) {
    const store = await readStore();
    const videoTitle = getCurrentVideoTitle();
    store[videoId] = state.markers.map((marker) => ({
      ...marker,
      videoTitle: marker.videoTitle || videoTitle
    }));
    await writeStore(store);
  }

  function ensureDotsLayer() {
    if (!state.progressContainer) {
      return;
    }
    if (window.getComputedStyle(state.progressContainer).position === "static") {
      state.progressContainer.style.position = "relative";
    }
    let layer = state.progressContainer.querySelector(".yt-marker-dots-layer");
    if (!layer) {
      layer = document.createElement("div");
      layer.className = "yt-marker-dots-layer";
      state.progressContainer.appendChild(layer);
    }
    state.dotsLayer = layer;
  }

  function clearDots() {
    if (state.dotsLayer) {
      state.dotsLayer.textContent = "";
    }
  }

  function renderDots() {
    if (!state.video || !state.dotsLayer || !state.dotsLayer.isConnected) {
      return;
    }
    const duration = Number(state.video.duration);
    clearDots();
    if (!Number.isFinite(duration) || duration <= 0) {
      return;
    }

    for (const marker of state.markers) {
      const percent = Math.min(100, Math.max(0, (marker.seconds / duration) * 100));
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = marker.id === CONTINUE_LATER_ID ? "yt-marker-dot continue-later" : "yt-marker-dot";
      dot.style.left = `${percent}%`;
      dot.title = `${marker.label} (${formatTime(marker.seconds)}) - right-click or Shift+click to delete`;
      dot.setAttribute("aria-label", dot.title);
      dot.addEventListener("click", (event) => {
        if (event.shiftKey) {
          event.preventDefault();
          event.stopPropagation();
          deleteMarker(marker.id);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (state.video) {
          state.video.currentTime = marker.seconds;
          state.video.play().catch(() => {});
        }
      });
      dot.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        event.stopPropagation();
        deleteMarker(marker.id);
      });
      state.dotsLayer.appendChild(dot);
    }
  }

  function scheduleRenderDots() {
    if (state.renderTimer) {
      window.clearTimeout(state.renderTimer);
    }
    state.renderTimer = window.setTimeout(() => {
      state.renderTimer = null;
      ensureDotsLayer();
      renderDots();
    }, 50);
  }

  function bindVideoEvents(video) {
    if (state.boundVideo === video) {
      return;
    }
    if (state.boundVideo) {
      state.boundVideo.removeEventListener("loadedmetadata", scheduleRenderDots);
      state.boundVideo.removeEventListener("durationchange", scheduleRenderDots);
    }
    state.boundVideo = video;
    if (video) {
      video.addEventListener("loadedmetadata", scheduleRenderDots);
      video.addEventListener("durationchange", scheduleRenderDots);
    }
  }

  async function upsertMarker(label, isContinueLater) {
    if (!state.videoId || !state.video) {
      return;
    }

    const seconds = Math.floor(state.video.currentTime || 0);
    const safeLabel = label && label.trim() ? label.trim() : "Continue later";
    const videoTitle = getCurrentVideoTitle();

    let savedMarker;

    if (isContinueLater) {
      const existingIndex = state.markers.findIndex((marker) => marker.id === CONTINUE_LATER_ID);
      const next = {
        id: CONTINUE_LATER_ID,
        seconds,
        label: "Continue later",
        videoTitle,
        createdAt: Date.now()
      };
      if (existingIndex >= 0) {
        state.markers[existingIndex] = next;
      } else {
        state.markers.push(next);
      }
      savedMarker = next;
    } else {
      savedMarker = {
        id: crypto.randomUUID(),
        seconds,
        label: safeLabel,
        videoTitle,
        createdAt: Date.now()
      };
      state.markers.push(savedMarker);
    }

    state.markers.sort((a, b) => a.seconds - b.seconds);
    await saveMarkers(state.videoId);
    renderDots();
    return savedMarker;
  }

  async function deleteMarker(markerId) {
    if (!state.videoId) {
      return;
    }
    const beforeLength = state.markers.length;
    state.markers = state.markers.filter((marker) => marker.id !== markerId);
    if (state.markers.length === beforeLength) {
      return;
    }
    await saveMarkers(state.videoId);
    renderDots();
  }

  function createIcon(pathDefs) {
    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    for (const d of pathDefs) {
      const path = document.createElementNS(svgNs, "path");
      path.setAttribute("d", d);
      svg.appendChild(path);
    }

    return svg;
  }

  function createControlButton(iconNode, label, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ytp-button yt-marker-control";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.appendChild(iconNode);
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      Promise.resolve(onClick()).catch(handleAsyncError);
    });
    return button;
  }

  function ensureControls() {
    if (!state.player) {
      return;
    }
    const rightControls = state.player.querySelector(".ytp-right-controls");
    if (!rightControls) {
      log("Right controls not found yet");
      return;
    }

    let host = rightControls.querySelector(".yt-marker-controls");
    if (!host) {
      host = document.createElement("div");
      host.className = "yt-marker-controls";

      const quickSaveIcon = createIcon([
        "M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z",
        "m9 10 2 2 4-4"
      ]);
      const namedMarkerIcon = createIcon(["m18 15-6-6-6 6"]);

      const continueButton = createControlButton(quickSaveIcon, "Quick save Continue later marker", async () => {
        const marker = await upsertMarker("Continue later", true);
        if (marker) {
          continueButton.classList.add("yt-marker-saved");
          continueButton.title = `Saved at ${formatTime(marker.seconds)}`;
          window.setTimeout(() => {
            continueButton.classList.remove("yt-marker-saved");
            continueButton.title = "Quick save Continue later marker";
          }, 700);
        }
      });

      const customButton = createControlButton(namedMarkerIcon, "Add new named marker", async () => {
        const input = window.prompt("Marker name", "");
        if (input === null) {
          return;
        }
        const label = input.trim() || "Continue later";
        const isContinueLater = label.toLowerCase() === "continue later";
        const marker = await upsertMarker(label, isContinueLater);
        if (marker) {
          customButton.classList.add("yt-marker-saved");
          window.setTimeout(() => {
            customButton.classList.remove("yt-marker-saved");
          }, 700);
        }
      });

      host.appendChild(continueButton);
      host.appendChild(customButton);
      rightControls.prepend(host);
      log("Control buttons injected");
    }

    state.controlsHost = host;
  }

  function getPlayerRefs() {
    const player = document.querySelector("#movie_player");
    const video = document.querySelector("video.html5-main-video");
    const progressContainer = player ? player.querySelector(".ytp-progress-bar-container") : null;
    return { player, video, progressContainer };
  }

  async function initializeForCurrentVideo() {
    const token = ++state.initToken;
    const videoId = getVideoIdFromUrl(location.href);
    if (!videoId) {
      teardown();
      return;
    }

    const { player, video, progressContainer } = getPlayerRefs();
    if (!player || !video || !progressContainer) {
      log("Waiting for player elements", {
        hasPlayer: Boolean(player),
        hasVideo: Boolean(video),
        hasProgress: Boolean(progressContainer)
      });
      return;
    }

    const sameVideo = state.ready && state.videoId === videoId;
    state.videoId = videoId;
    state.player = player;
    state.video = video;
    state.progressContainer = progressContainer;
    bindVideoEvents(video);

    ensureControls();
    ensureDotsLayer();

    if (!sameVideo) {
      const markers = await loadMarkers(videoId);
      if (token !== state.initToken || state.videoId !== videoId) {
        return;
      }
      state.markers = markers;
    }

    renderDots();
    state.ready = true;
    log("Initialized for video", videoId, "markers", state.markers.length);
  }

  function teardown() {
    state.videoId = null;
    state.video = null;
    state.player = null;
    state.progressContainer = null;
    state.dotsLayer = null;
    state.controlsHost = null;
    state.markers = [];
    state.ready = false;
    state.initToken += 1;
    bindVideoEvents(null);
    if (state.renderTimer) {
      window.clearTimeout(state.renderTimer);
      state.renderTimer = null;
    }
  }

  function maybeReinitialize() {
    if (location.href === state.lastUrl && state.ready) {
      const refs = getPlayerRefs();
      if (refs.player && refs.video && refs.progressContainer) {
        const progressChanged = state.progressContainer !== refs.progressContainer;
        const videoChanged = state.video !== refs.video;
        if (progressChanged || !refs.progressContainer.querySelector(".yt-marker-dots-layer")) {
          state.progressContainer = refs.progressContainer;
          ensureDotsLayer();
          renderDots();
        }
        if (videoChanged) {
          state.video = refs.video;
          bindVideoEvents(refs.video);
          scheduleRenderDots();
        }
        if (!refs.player.querySelector(".yt-marker-controls")) {
          state.player = refs.player;
          ensureControls();
        }
        return;
      }
    }
    state.lastUrl = location.href;
    initializeForCurrentVideo();
  }

  document.addEventListener("yt-navigate-finish", maybeReinitialize, true);
  window.addEventListener("popstate", maybeReinitialize, true);
  window.addEventListener("hashchange", maybeReinitialize, true);
  document.addEventListener("DOMContentLoaded", maybeReinitialize, true);

  const storageApi = getChromeApi() || getBrowserApi();
  if (storageApi && storageApi.storage && storageApi.storage.onChanged) {
    storageApi.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !state.videoId || !changes[STORAGE_KEY]) {
        return;
      }
      const nextStore = normalizeStore(changes[STORAGE_KEY].newValue);
      state.markers = normalizeMarkers(nextStore[state.videoId]);
      scheduleRenderDots();
    });
  }

  const observer = new MutationObserver(() => {
    maybeReinitialize();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  setInterval(maybeReinitialize, 1500);
  log("Content script loaded on", location.href);
  initializeForCurrentVideo();
})();
