# Video Scraper

A Manifest V3 Chrome extension that finds the video sources on the page you're looking at and downloads them.

## Install

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. **Load unpacked** → select this directory.

No build step and no dependencies — the sources load as-is. There's no `icons` entry in the manifest, so Chrome shows the default puzzle-piece icon; drop PNGs in and add an `"icons"` block if you want branding.

## How to use

Open a page with a video, click the toolbar button. The badge shows how many sources were found for that tab.

If the list is empty: **press play, wait a second, then hit Rescan.** Most streaming players fetch nothing until playback starts, so there is genuinely nothing to find before then.

## How it finds things

Two independent passes, because either one alone misses most of the web:

**DOM scan** (`content.js`, runs in every frame) — `<video>` / `<source>` elements, lazy-load `data-src` attributes, `og:video` and `twitter:player:stream` meta tags, schema.org `VideoObject` JSON-LD, and player iframes. A `MutationObserver` plus `loadedmetadata`/`play` listeners re-scan as players mount and swap quality variants.

**Network sniff** (`background.js`) — a non-blocking `webRequest.onHeadersReceived` listener classifies every response by URL extension and `Content-Type`. This is the pass that matters: a modern player hands `<video>` a `blob:` URL backed by Media Source Extensions, so the DOM shows nothing downloadable, but the underlying `.m3u8`/`.mpd` manifest and its segments still cross the network in plain sight. Response headers also give you the file size (`Content-Length`, or the total from `Content-Range` on a partial request).

Results are keyed by `origin + pathname`, so range requests and cache-busting query params collapse into one entry, and later sightings merge in fields earlier ones lacked.

## What each result type gives you

| Kind | Action | Why |
| --- | --- | --- |
| `file` | **Download** | A real `.mp4`/`.webm`. Goes straight through `chrome.downloads`. |
| `hls` / `dash` | **Copy ffmpeg** | An adaptive stream is thousands of separate segments; `ffmpeg -i … -c copy` reassembles them. |
| `embed` | **Copy yt-dlp** | A hosted player (YouTube, Vimeo, …) resolves its real source server-side. |
| `blob` | — | Assembled in page memory, no fetchable address. Use the `hls`/`dash` entry instead. |

Every entry also offers **Copy URL** and **Copy curl**. Reach for curl when a direct download fails with a 403: `chrome.downloads` cannot set request headers, and many CDNs reject requests without a matching `Referer`. The generated curl command includes both the referer and your user agent.

## Limitations worth knowing

- **DRM-protected video cannot be downloaded.** Netflix, Disney+ and similar decrypt inside Widevine, in a path no extension can observe. You'll see the manifest; the segments are encrypted and stay that way.
- HLS/DASH need `ffmpeg` on your machine — the extension deliberately doesn't try to merge segments in-page.
- Pages Chrome shields from extensions (`chrome://`, the Web Store, the built-in PDF viewer) get network sniffing only, no DOM scan.

## State model

MV3 service workers are evicted after ~30s idle, so nothing can live in module scope. All per-tab state sits in `chrome.storage.session` under `tab:<id>`, and every mutation runs through `update()` in `background.js`, which serializes read-modify-write against a promise chain — concurrent `webRequest` events in the same tick would otherwise overwrite each other. State clears on a top-frame `webNavigation.onCommitted` (a plain reload counts; an SPA route change doesn't) and on tab close.

## Files

| File | Role |
| --- | --- |
| `manifest.json` | MV3 manifest, permissions |
| `background.js` | Service worker: network sniffing, dedupe, per-tab store, badge |
| `media.js` | Shared classification (ES module, service worker only) |
| `content.js` | DOM scanner, injected into every frame |
| `popup.html` / `popup.css` / `popup.js` | The UI |

Note that `content.js` repeats a little of `media.js` rather than importing it — content scripts aren't ES modules and can't use `import`.

## Scope

Use this on video you have the right to save. It's a fetch-and-save tool, not a DRM circumvention tool, and it makes no attempt to be one.
