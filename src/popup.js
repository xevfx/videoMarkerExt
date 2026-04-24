(function () {
  const STORAGE_KEY = "yt_video_markers_v1";
  const STORAGE_BACKUP_KEY = "yt_video_markers_backup_v1";

  const statusEl = document.getElementById("status");
  const videoListEl = document.getElementById("videoList");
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

    for (const key of Object.keys(backup)) {
      if (!Array.isArray(merged[key]) && Array.isArray(backup[key])) {
        merged[key] = backup[key];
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
        markerCount: markers.length,
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`
      });
    }
    videos.sort((a, b) => a.videoId.localeCompare(b.videoId));
    return videos;
  }

  function setStatus(message, isError) {
    statusEl.textContent = message || "";
    statusEl.classList.toggle("error", Boolean(isError));
  }

  function renderVideos(videos) {
    videoListEl.textContent = "";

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

      const link = document.createElement("a");
      link.className = "video-link";
      link.href = video.url;
      link.target = "_blank";
      link.rel = "noreferrer noopener";
      link.textContent = video.url;

      const meta = document.createElement("div");
      meta.className = "meta";
      meta.textContent = `${video.markerCount} marker${video.markerCount === 1 ? "" : "s"}`;

      item.appendChild(link);
      item.appendChild(meta);
      videoListEl.appendChild(item);
    }
  }

  async function getMergedStore() {
    const result = await storageGet([STORAGE_KEY, STORAGE_BACKUP_KEY]);
    return mergeStoreData(result[STORAGE_KEY], result[STORAGE_BACKUP_KEY]);
  }

  async function refreshList() {
    try {
      const mergedStore = await getMergedStore();
      const videos = extractVideos(mergedStore);
      renderVideos(videos);
      setStatus("");
    } catch (error) {
      setStatus(`Failed to load markers: ${error.message}`, true);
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
