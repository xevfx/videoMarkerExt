# YouTube Video Markers (Chromium + Firefox)

This extension adds marker dots to the YouTube timeline and saves them locally.

## Features

- YouTube-only support (`youtube.com/watch?v=...`)
- Save markers at the current play time automatically
- Marker dots appear on the timeline
- Hover a dot to see marker name + time
- Click a dot to jump to that point
- `Continue later` special marker that updates in place
- Data stored locally with browser extension storage API (`storage.local`) plus an on-page local backup (`localStorage`) for resilience

## How to use

- Open any YouTube watch page
- Use the new controls near player buttons:
  - Bookmark-check icon = quick save/update `Continue later`
  - Chevron-up icon = create a named marker
- Hover timeline dots to see marker labels
- Click timeline dots to seek

From the extension icon menu:

- View every saved video as a clickable YouTube link
- Delete all saved markers across all videos

## Install (Chromium)

1. Open `chrome://extensions/`
2. Enable Developer mode
3. Click **Load unpacked**
4. Select this folder: `videoMarkerExt`

Works similarly in Brave/Edge/Opera with their extensions page.

## Install (Firefox)

Temporary install:

1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on...**
3. Select `manifest.json` from this folder

Note: temporary add-ons are removed when Firefox restarts.

## Firefox Add-ons submission readiness

This project is compatible with Firefox WebExtensions and includes Gecko settings in `manifest.json`.

The manifest also declares no external data collection for Firefox:

- `browser_specific_settings.gecko.data_collection_permissions.required = ["none"]`

Before submitting to AMO, make sure:

- No copyrighted/trademarked image is used without rights (current icon is from `Reze pfp.jpeg`; replace if you do not own usage rights)
- Test on a clean Firefox profile
- Zip the extension contents (not the parent folder)

## Storage format

- Top-level key: `yt_video_markers_v1`
- Per-video key: YouTube video id
- Marker shape:

```json
{
  "id": "continue-later or uuid",
  "seconds": 723,
  "label": "Continue later",
  "createdAt": 1713900000000
}
```
