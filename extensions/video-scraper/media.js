// Shared classification helpers. Imported by the service worker (type: module).
// The content script does NOT import this — content scripts are not modules — so it
// carries its own, much smaller, DOM-only logic.

/** @typedef {"file"|"hls"|"dash"|"blob"|"embed"} MediaKind */

const VIDEO_EXTENSIONS = [
  "mp4",
  "m4v",
  "webm",
  "mov",
  "mkv",
  "avi",
  "flv",
  "ogv",
  "ogg",
  "3gp",
  "mpg",
  "mpeg",
  "wmv",
];

// Segment requests: there are hundreds of them per stream and none is useful on its
// own. We count them but never list them — the manifest is the thing worth grabbing.
const SEGMENT_EXTENSIONS = ["ts", "m4s", "cmfv", "cmfa", "aac", "vtt"];

const EMBED_HOSTS = [
  "youtube.com",
  "youtube-nocookie.com",
  "youtu.be",
  "vimeo.com",
  "dailymotion.com",
  "bilibili.com",
  "twitch.tv",
  "streamable.com",
  "wistia.net",
  "brightcove.net",
  "jwplayer.com",
];

/** Path extension, lowercased, query and fragment stripped. */
export function extensionOf(url) {
  try {
    const { pathname } = new URL(url);
    const last = pathname.split("/").pop() ?? "";
    const dot = last.lastIndexOf(".");
    return dot === -1 ? "" : last.slice(dot + 1).toLowerCase();
  } catch {
    return "";
  }
}

export function isEmbedHost(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return EMBED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/**
 * Decide what a network response is, from its URL and Content-Type.
 * Returns null for anything that isn't media worth surfacing.
 * @returns {{ kind: MediaKind } | { segment: true } | null}
 */
export function classify(url, contentType) {
  const ext = extensionOf(url);
  const mime = (contentType ?? "").split(";")[0].trim().toLowerCase();

  if (ext === "m3u8" || mime === "application/vnd.apple.mpegurl" || mime === "application/x-mpegurl") {
    return { kind: "hls" };
  }
  if (ext === "mpd" || mime === "application/dash+xml") {
    return { kind: "dash" };
  }

  // Order matters: .ts is both "MPEG transport stream segment" and a common path
  // suffix, but a segment never carries a top-level video/* container mime.
  if (SEGMENT_EXTENSIONS.includes(ext) || mime === "video/mp2t" || mime === "video/iso.segment") {
    return { segment: true };
  }

  if (VIDEO_EXTENSIONS.includes(ext)) return { kind: "file" };
  if (mime.startsWith("video/")) return { kind: "file" };

  return null;
}

/**
 * Dedupe key. Range requests re-fetch the same asset with a different `Range`
 * header (same URL) and some CDNs append cache-busting params, so we key on
 * origin + path and keep the first full URL we saw.
 */
export function dedupeKey(url) {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

/** Best-effort byte size from response headers. */
export function sizeFromHeaders(headers) {
  const get = (name) => headers.find((h) => h.name.toLowerCase() === name)?.value;

  // A 206 reports only the slice in Content-Length; the total lives in Content-Range.
  const range = get("content-range");
  if (range) {
    const total = range.split("/")[1];
    if (total && total !== "*") {
      const n = Number(total);
      if (Number.isFinite(n) && n > 0) return n;
    }
  }

  const length = get("content-length");
  if (length) {
    const n = Number(length);
    if (Number.isFinite(n) && n > 0) return n;
  }

  return null;
}

export function headerValue(headers, name) {
  return headers?.find((h) => h.name.toLowerCase() === name)?.value ?? null;
}
