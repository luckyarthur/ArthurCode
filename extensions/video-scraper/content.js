// DOM-side scanner. Runs in every frame; the service worker attributes findings to
// sender.tab.id, so a video inside an iframe lands in the right tab's list.
//
// This is deliberately not a module (content scripts can't be), so it repeats a
// little of media.js rather than importing it.

const VIDEO_EXTENSION_RE = /\.(mp4|m4v|webm|mov|mkv|avi|flv|ogv|3gp|mpe?g|wmv)(\?|#|$)/i;

/** Everything found this document, keyed by URL, so we only report what's new. */
const reported = new Set();

function absolute(url) {
  if (!url) return null;
  try {
    return new URL(url, location.href).href;
  } catch {
    return null;
  }
}

function kindOf(url) {
  if (url.startsWith("blob:")) return "blob";
  if (/\.m3u8(\?|#|$)/i.test(url)) return "hls";
  if (/\.mpd(\?|#|$)/i.test(url)) return "dash";
  return "file";
}

function collect() {
  /** @type {Array<object>} */
  const found = [];

  const push = (rawUrl, extra = {}) => {
    const url = absolute(rawUrl);
    if (!url) return;
    if (!/^(https?:|blob:)/i.test(url)) return; // skip data:, about:, javascript:
    if (reported.has(url)) return;
    reported.add(url);
    found.push({
      url,
      kind: kindOf(url),
      title: document.title || null,
      pageUrl: location.href,
      mime: null,
      size: null,
      width: null,
      height: null,
      duration: null,
      ...extra,
    });
  };

  // 1. <video> elements — currentSrc is what's actually playing, which differs
  //    from src whenever the player swapped in a quality variant.
  for (const video of document.querySelectorAll("video")) {
    const dims = {
      width: video.videoWidth || null,
      height: video.videoHeight || null,
      duration: Number.isFinite(video.duration) ? Math.round(video.duration) : null,
    };
    push(video.currentSrc || video.src, dims);
    for (const source of video.querySelectorAll("source")) {
      push(source.src || source.getAttribute("src"), { ...dims, mime: source.type || null });
    }
  }

  // 2. Bare <source> / <embed> outside a <video>, and lazy-loading data attributes.
  for (const el of document.querySelectorAll("embed[src], [data-src], [data-video-src], [data-url]")) {
    const candidate =
      el.getAttribute("data-video-src") ||
      el.getAttribute("data-src") ||
      el.getAttribute("data-url") ||
      el.getAttribute("src");
    if (candidate && (VIDEO_EXTENSION_RE.test(candidate) || /\.(m3u8|mpd)/i.test(candidate))) {
      push(candidate);
    }
  }

  // 3. Open Graph / Twitter player metadata — the canonical file on most
  //    news and blog embeds.
  const metaSelectors = [
    'meta[property="og:video"]',
    'meta[property="og:video:url"]',
    'meta[property="og:video:secure_url"]',
    'meta[name="twitter:player:stream"]',
  ];
  for (const meta of document.querySelectorAll(metaSelectors.join(","))) {
    push(meta.getAttribute("content"));
  }

  // 4. schema.org VideoObject in JSON-LD.
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse(script.textContent ?? "");
    } catch {
      continue; // malformed JSON-LD is common; ignore it
    }
    const queue = Array.isArray(data) ? [...data] : [data];
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== "object") continue;
      if (Array.isArray(node["@graph"])) queue.push(...node["@graph"]);
      if (node["@type"] === "VideoObject") {
        push(node.contentUrl, { title: node.name || null });
        push(node.embedUrl, { title: node.name || null });
      }
      for (const value of Object.values(node)) {
        if (value && typeof value === "object") queue.push(value);
      }
    }
  }

  // 5. Player iframes. Not downloadable directly, but the popup can hand the URL
  //    to yt-dlp, which is the right tool for a hosted player.
  for (const frame of document.querySelectorAll("iframe[src]")) {
    const src = absolute(frame.getAttribute("src"));
    if (src && /(youtube|youtu\.be|vimeo|dailymotion|bilibili|twitch|streamable|wistia|brightcove|jwplayer)/i.test(src)) {
      push(src, { kind: "embed" });
    }
  }

  return found;
}

function report() {
  const items = collect();
  if (items.length === 0) return;
  // The worker may be mid-restart; a dropped report is re-sent by the next scan.
  chrome.runtime.sendMessage({ type: "dom-media", items }).catch(() => {});
}

// Players mount late and swap sources on quality changes, so one scan at
// document_idle is never enough. Observe, but coalesce: a busy page can fire
// thousands of mutations a second and each scan walks the whole DOM.
let pending = null;
function scheduleScan(delay = 400) {
  if (pending) return;
  pending = setTimeout(() => {
    pending = null;
    report();
  }, delay);
}

report();
new MutationObserver(() => scheduleScan()).observe(document.documentElement, {
  childList: true,
  subtree: true,
  attributes: true,
  attributeFilter: ["src", "data-src", "data-video-src"],
});

// `loadedmetadata` is when currentSrc, dimensions and duration become real.
document.addEventListener("loadedmetadata", () => scheduleScan(0), true);
document.addEventListener("play", () => scheduleScan(0), true);

// Explicit rescan from the popup's refresh button.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === "rescan") {
    reported.clear();
    report();
    sendResponse({ ok: true });
  }
});
