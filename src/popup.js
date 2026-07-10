(function () {
  const STORAGE_KEY = "yt_video_markers_v1";
  const STORAGE_BACKUP_KEY = "yt_video_markers_backup_v1";

  const statusEl = document.getElementById("status");
  const videoListEl = document.getElementById("videoList");
  const videoSummaryEl = document.getElementById("videoSummary");
  const deleteAllButton = document.getElementById("deleteAllButton");

  function getApi() {
    if (typeof browser !== "undefined" && browser.storage && browser.storage.local) {
      return { type: "browser", api: browser };
    }
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
      return { type: "chrome", api: chrome };
    }
    return null;
  }

  function normalizeStore(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {};
    }
    return value;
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

  function getFirstMarkerTime(markers) {
    if (!Array.isArray(markers) || markers.length === 0) {
      return "";
    }
    const first = markers
      .filter((marker) => Number.isFinite(marker.seconds))
      .sort((a, b) => a.seconds - b.seconds)[0];
    return first ? formatTime(first.seconds) : "";
  }

  function getVideoTitleFromMarkers(markers) {
    if (!Array.isArray(markers)) {
      return "";
    }
    const sortedMarkers = [...markers].sort((a, b) => getNewestMarkerTimestamp([b]) - getNewestMarkerTimestamp([a]));
    const titledMarker = sortedMarkers.find((marker) => typeof marker.videoTitle === "string" && marker.videoTitle.trim());
    return titledMarker ? titledMarker.videoTitle.trim() : "";
  }

  async function fetchVideoTitle(videoId) {
    const url = `https://www.youtube.com/oembed?url=${encodeURIComponent(
      `https://www.youtube.com/watch?v=${videoId}`
    )}&format=json`;
    const response = await fetch(url);
    if (!response.ok) {
      return "";
    }
    const data = await response.json();
    return typeof data.title === "string" ? data.title.trim() : "";
  }

  async function storageGet(keys) {
    const holder = getApi();
    if (!holder) {
      return {};
    }

    if (holder.type === "browser") {
      const result = await holder.api.storage.local.get(keys);
      return result || {};
    }

    return new Promise((resolve, reject) => {
      holder.api.storage.local.get(keys, (result) => {
        const lastError = holder.api.runtime && holder.api.runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }
        resolve(result || {});
      });
    });
  }

  async function storageSet(data) {
    const holder = getApi();
    if (!holder) {
      return;
    }

    if (holder.type === "browser") {
      await holder.api.storage.local.set(data);
      return;
    }

    await new Promise((resolve, reject) => {
      holder.api.storage.local.set(data, () => {
        const lastError = holder.api.runtime && holder.api.runtime.lastError;
        if (lastError) {
          reject(new Error(lastError.message));
          return;
        }
        resolve();
      });
    });
  }

  function mergeStoreData(primaryData, backupData) {
    const primary = normalizeStore(primaryData);
    const backup = normalizeStore(backupData);
    const merged = { ...backup, ...primary };
    const keys = new Set([...Object.keys(primary), ...Object.keys(backup)]);

    for (const key of keys) {
      const primaryMarkers = primary[key];
      const backupMarkers = backup[key];
      const hasPrimary = Array.isArray(primaryMarkers);
      const hasBackup = Array.isArray(backupMarkers);

      if (hasPrimary && hasBackup) {
        const primaryNewest = getNewestMarkerTimestamp(primaryMarkers);
        const backupNewest = getNewestMarkerTimestamp(backupMarkers);
        merged[key] = backupNewest > primaryNewest ? backupMarkers : primaryMarkers;
      } else if (hasBackup && !hasPrimary) {
        merged[key] = backup[key];
      } else if (hasPrimary) {
        merged[key] = primaryMarkers;
      }
    }

    return merged;
  }

  function extractVideos(store) {
    const videos = [];
    for (const [videoId, markers] of Object.entries(store)) {
      if (!Array.isArray(markers) || markers.length === 0) {
        continue;
      }
      videos.push({
        videoId,
        title: getVideoTitleFromMarkers(markers),
        markerCount: markers.length,
        firstMarkerTime: getFirstMarkerTime(markers),
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
      });
    }
    videos.sort((a, b) => b.markerCount - a.markerCount || a.videoId.localeCompare(b.videoId));
    return videos;
  }

  function setStatus(message, isError) {
    statusEl.textContent = message || "";
    statusEl.classList.toggle("error", Boolean(isError));
  }

  function renderVideos(videos) {
    videoListEl.textContent = "";
    videoSummaryEl.textContent = `${videos.length} video${videos.length === 1 ? "" : "s"}`;

    if (videos.length === 0) {
      const li = document.createElement("li");
      li.className = "empty";
      li.textContent = "No saved videos yet.";
      videoListEl.appendChild(li);
      return;
    }

    for (const video of videos) {
      const item = document.createElement("li");
      item.className = "video-item";

      const details = document.createElement("div");
      details.className = "video-details";

      const link = document.createElement("a");
      link.className = "video-link";
      link.href = video.url;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.textContent = video.title || video.videoId;

      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = `${video.markerCount} marker${video.markerCount === 1 ? "" : "s"}${
        video.firstMarkerTime ? `, first at ${video.firstMarkerTime}` : ""
      }`;

      const deleteButton = document.createElement("button");
      deleteButton.className = "delete-video-button";
      deleteButton.type = "button";
      deleteButton.textContent = "Delete";
      deleteButton.setAttribute("aria-label", `Delete saved markers for ${video.title || video.videoId}`);
      deleteButton.addEventListener("click", () => {
        deleteVideoMarkers(video.videoId, deleteButton);
      });

      details.appendChild(link);
      details.appendChild(meta);
      item.appendChild(details);
      item.appendChild(deleteButton);
      videoListEl.appendChild(item);
    }
  }

  async function getMergedStore() {
    const result = await storageGet([STORAGE_KEY, STORAGE_BACKUP_KEY]);
    return mergeStoreData(result[STORAGE_KEY], result[STORAGE_BACKUP_KEY]);
  }

  async function enrichMissingTitles(videos) {
    const missingTitleVideos = videos.filter((video) => !video.title);
    if (missingTitleVideos.length === 0) {
      return;
    }

    const titleByVideoId = {};
    for (const video of missingTitleVideos) {
      try {
        const title = await fetchVideoTitle(video.videoId);
        if (title) {
          titleByVideoId[video.videoId] = title;
        }
      } catch (_error) {
        // Older saves still work with the video ID fallback if title lookup is unavailable.
      }
    }

    const latestStore = await getMergedStore();
    let changed = false;
    for (const [videoId, title] of Object.entries(titleByVideoId)) {
      if (!Array.isArray(latestStore[videoId])) {
        continue;
      }
      latestStore[videoId] = latestStore[videoId].map((marker) => ({
        ...marker,
        videoTitle: marker.videoTitle || title
      }));
      changed = true;
    }

    if (!changed) {
      return;
    }

    await storageSet({
      [STORAGE_KEY]: latestStore,
      [STORAGE_BACKUP_KEY]: latestStore
    });
    renderVideos(extractVideos(latestStore));
  }

  async function refreshList() {
    try {
      const mergedStore = await getMergedStore();
      const videos = extractVideos(mergedStore);
      renderVideos(videos);
      setStatus("");
      enrichMissingTitles(videos).catch(() => {});
    } catch (error) {
      setStatus(`Failed to load markers: ${error.message}`, true);
    }
  }

  async function deleteVideoMarkers(videoId, button) {
    button.disabled = true;
    try {
      const result = await storageGet([STORAGE_KEY, STORAGE_BACKUP_KEY]);
      const primaryStore = normalizeStore(result[STORAGE_KEY]);
      const backupStore = normalizeStore(result[STORAGE_BACKUP_KEY]);

      delete primaryStore[videoId];
      delete backupStore[videoId];

      await storageSet({
        [STORAGE_KEY]: primaryStore,
        [STORAGE_BACKUP_KEY]: backupStore
      });

      await refreshList();
      setStatus("Saved markers deleted.", false);
    } catch (error) {
      button.disabled = false;
      setStatus(`Delete failed: ${error.message}`, true);
    }
  }

  async function deleteAllMarkers(isShiftKey) {
    if (!isShiftKey) {
      setStatus("Hold Shift and click to delete all markers.", true);
      return;
    }

    deleteAllButton.disabled = true;
    try {
      await storageSet({
        [STORAGE_KEY]: {},
        [STORAGE_BACKUP_KEY]: {}
      });
      setStatus("All markers deleted.", false);
      renderVideos([]);
    } catch (error) {
      setStatus(`Delete failed: ${error.message}`, true);
    } finally {
      deleteAllButton.disabled = false;
    }
  }

  deleteAllButton.addEventListener("click", (event) => {
    deleteAllMarkers(event.shiftKey);
  });

  refreshList();
})();
