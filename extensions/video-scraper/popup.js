const listEl = document.getElementById("list");
const emptyEl = document.getElementById("empty");
const summaryEl = document.getElementById("summary");
const toastEl = document.getElementById("toast");

const KIND_LABEL = {
  file: "file",
  hls: "hls",
  dash: "dash",
  blob: "blob",
  embed: "embed",
};

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function formatSize(bytes) {
  if (!bytes) return null;
  const units = ["B", "KB", "MB", "GB"];
  let n = bytes;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${n < 10 && i > 0 ? n.toFixed(1) : Math.round(n)} ${units[i]}`;
}

function formatDuration(seconds) {
  if (!seconds) return null;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Windows/macOS both reject these in filenames, and Chrome rejects the whole download. */
function safeFilename(name, extension) {
  const base = (name || "video")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${base || "video"}.${extension}`;
}

function extensionFor(item) {
  try {
    const path = new URL(item.url).pathname;
    const match = path.match(/\.([a-z0-9]{2,5})$/i);
    if (match) return match[1].toLowerCase();
  } catch {
    /* fall through */
  }
  if (item.mime?.includes("webm")) return "webm";
  return "mp4";
}

function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function toast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  setTimeout(() => {
    toastEl.hidden = true;
  }, 1800);
}

async function copy(text, label) {
  await navigator.clipboard.writeText(text);
  toast(`${label} copied`);
}

function button(label, title, onClick, className = "") {
  const el = document.createElement("button");
  el.textContent = label;
  el.title = title;
  if (className) el.className = className;
  el.addEventListener("click", onClick);
  return el;
}

function render(store) {
  const items = Object.values(store?.items ?? {}).sort((a, b) => {
    // Direct files first — they're the ones that download in one click.
    const rank = { file: 0, hls: 1, dash: 2, embed: 3, blob: 4 };
    return (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || (b.size ?? 0) - (a.size ?? 0);
  });

  listEl.replaceChildren();
  emptyEl.hidden = items.length > 0;

  const segments = store?.segments ?? 0;
  summaryEl.textContent = items.length
    ? `${items.length} source${items.length === 1 ? "" : "s"}` +
      (segments ? ` · ${segments} stream segments seen` : "")
    : segments
      ? `${segments} stream segments seen, but no manifest yet`
      : "";

  for (const item of items) {
    const li = document.createElement("li");

    const row = document.createElement("div");
    row.className = "row";

    const badge = document.createElement("span");
    badge.className = `badge ${item.kind}`;
    badge.textContent = KIND_LABEL[item.kind] ?? item.kind;
    row.append(badge);

    const meta = document.createElement("span");
    meta.className = "meta";
    meta.textContent = [
      item.width && item.height ? `${item.width}×${item.height}` : null,
      formatDuration(item.duration),
      formatSize(item.size),
      item.source,
    ]
      .filter(Boolean)
      .join(" · ");
    row.append(meta);
    li.append(row);

    const url = document.createElement("code");
    url.className = "url";
    url.textContent = item.url.length > 160 ? `${item.url.slice(0, 160)}…` : item.url;
    url.title = item.url;
    li.append(url);

    const buttons = document.createElement("div");
    buttons.className = "buttons";
    const filename = safeFilename(item.title ?? store?.pageUrl ?? "video", extensionFor(item));

    if (item.kind === "file") {
      buttons.append(
        button("Download", "Save with Chrome's download manager", async () => {
          try {
            await chrome.downloads.download({ url: item.url, filename, saveAs: false });
            toast("Download started");
          } catch (error) {
            // Usually a CDN that requires a Referer, which the downloads API
            // cannot set. curl can.
            toast(`Blocked — try “Copy curl”: ${error.message}`);
          }
        }, "primary"),
      );
    }

    if (item.kind === "hls" || item.kind === "dash") {
      const note = document.createElement("p");
      note.className = "note";
      note.textContent =
        "Adaptive stream — thousands of separate segments. ffmpeg reassembles them into one file.";
      li.append(note);

      buttons.append(
        button(
          "Copy ffmpeg",
          "Paste into a terminal to download and remux the stream",
          () =>
            copy(
              `ffmpeg -i ${shellQuote(item.url)} -c copy ${shellQuote(safeFilename(item.title, "mp4"))}`,
              "ffmpeg command",
            ),
          "primary",
        ),
      );
    }

    if (item.kind === "embed") {
      const note = document.createElement("p");
      note.className = "note";
      note.textContent = "Hosted player. yt-dlp resolves these properly.";
      li.append(note);

      buttons.append(
        button(
          "Copy yt-dlp",
          "Paste into a terminal",
          () => copy(`yt-dlp ${shellQuote(item.url)}`, "yt-dlp command"),
          "primary",
        ),
      );
    }

    if (item.kind === "blob") {
      const note = document.createElement("p");
      note.className = "note";
      note.textContent =
        "blob: URL — the video is assembled in page memory and has no downloadable address. Check the hls/dash entries above, or press Rescan while it plays.";
      li.append(note);
    }

    buttons.append(button("Copy URL", "Copy the raw address", () => copy(item.url, "URL")));

    if (item.kind !== "blob") {
      buttons.append(
        button("Copy curl", "Includes the Referer some CDNs require", () =>
          copy(
            `curl -L -o ${shellQuote(filename)} ` +
              `-H ${shellQuote(`Referer: ${item.pageUrl ?? store?.pageUrl ?? ""}`)} ` +
              `-H ${shellQuote(`User-Agent: ${navigator.userAgent}`)} ` +
              shellQuote(item.url),
            "curl command",
          ),
        ),
      );
    }

    li.append(buttons);
    listEl.append(li);
  }
}

async function load() {
  const tab = await activeTab();
  if (!tab?.id) return;
  const key = `tab:${tab.id}`;
  const store = (await chrome.storage.session.get(key))[key];
  render(store);
}

document.getElementById("rescan").addEventListener("click", async () => {
  const tab = await activeTab();
  if (!tab?.id) return;
  try {
    // Broadcast to every frame — a video may live in an iframe.
    await chrome.tabs.sendMessage(tab.id, { type: "rescan" });
  } catch {
    // No content script on this page (chrome://, the Web Store, a PDF viewer).
    // Network sniffing still works there, so this is not fatal.
  }
  setTimeout(load, 250);
});

document.getElementById("clear").addEventListener("click", async () => {
  const tab = await activeTab();
  if (!tab?.id) return;
  await chrome.runtime.sendMessage({ type: "clear", tabId: tab.id });
  render(null);
});

// Live-update while the popup is open — streams get discovered as they play.
chrome.storage.session.onChanged.addListener(load);

load();
