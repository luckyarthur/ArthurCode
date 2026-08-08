import { classify, dedupeKey, isEmbedHost, sizeFromHeaders, headerValue } from "./media.js";

// MV3 service workers are evicted after ~30s idle, so nothing survives in module
// scope. All per-tab state lives in chrome.storage.session and every mutation goes
// through `update()`, which serializes read-modify-write against a promise chain —
// two webRequest events landing in the same tick would otherwise clobber each other.

const key = (tabId) => `tab:${tabId}`;
const MAX_ITEMS_PER_TAB = 200;

let writeChain = Promise.resolve();

/**
 * @param {number} tabId
 * @param {(store: {pageUrl: string|null, items: Record<string, any>, segments: number}) => boolean}
 *   mutate — return false to skip the write.
 */
function update(tabId, mutate) {
  writeChain = writeChain.then(async () => {
    const k = key(tabId);
    const stored = (await chrome.storage.session.get(k))[k];
    const store = stored ?? { pageUrl: null, items: {}, segments: 0 };

    if (mutate(store) === false) return;

    await chrome.storage.session.set({ [k]: store });
    await paintBadge(tabId, Object.keys(store.items).length);
  });
  return writeChain;
}

async function paintBadge(tabId, count) {
  try {
    await chrome.action.setBadgeText({ tabId, text: count > 0 ? String(count) : "" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#2f6feb" });
  } catch {
    // Tab closed between the write and the paint. Nothing to do.
  }
}

function record(tabId, item) {
  return update(tabId, (store) => {
    const k = dedupeKey(item.url);
    const existing = store.items[k];

    if (existing) {
      // Later sightings tend to be richer (a HEAD/206 carries the size, the DOM
      // carries dimensions), so merge rather than overwrite.
      for (const [field, value] of Object.entries(item)) {
        if (value !== null && value !== undefined && existing[field] == null) {
          existing[field] = value;
        }
      }
      return true;
    }

    if (Object.keys(store.items).length >= MAX_ITEMS_PER_TAB) return false;

    store.items[k] = { ...item, foundAt: Date.now() };
    return true;
  });
}

// ---------------------------------------------------------------------------
// Network sniffing
// ---------------------------------------------------------------------------

// Non-blocking webRequest listeners still work in MV3 (only the *blocking* ones
// were removed), which is what makes MSE/blob-backed players catchable at all:
// the page hands <video> a blob: URL, but the real segments and manifest still
// cross the network where we can see them.
chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0) return;

    const contentType = headerValue(details.responseHeaders, "content-type");
    const verdict = classify(details.url, contentType);
    if (!verdict) return;

    if (verdict.segment) {
      update(details.tabId, (store) => {
        store.segments = (store.segments ?? 0) + 1;
        return true;
      });
      return;
    }

    record(details.tabId, {
      url: details.url,
      kind: verdict.kind,
      source: "network",
      mime: contentType,
      size: sizeFromHeaders(details.responseHeaders ?? []),
      pageUrl: details.initiator ?? null,
      title: null,
      width: null,
      height: null,
      duration: null,
    });
  },
  { urls: ["<all_urls>"], types: ["media", "xmlhttprequest", "object", "other"] },
  ["responseHeaders"],
);

// ---------------------------------------------------------------------------
// DOM reports from the content script
// ---------------------------------------------------------------------------

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "dom-media") {
    const tabId = sender.tab?.id;
    if (tabId == null) return;

    for (const item of msg.items) {
      record(tabId, {
        ...item,
        source: "dom",
        kind: item.url.startsWith("blob:") ? "blob" : isEmbedHost(item.url) ? "embed" : item.kind,
        pageUrl: sender.tab?.url ?? item.pageUrl ?? null,
      });
    }

    update(tabId, (store) => {
      store.pageUrl = sender.tab?.url ?? store.pageUrl;
      return true;
    });
    return;
  }

  if (msg?.type === "clear") {
    reset(msg.tabId).then(() => sendResponse({ ok: true }));
    return true; // keep the message channel open for the async reply
  }
});

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

async function reset(tabId) {
  writeChain = writeChain.then(async () => {
    await chrome.storage.session.remove(key(tabId));
    await paintBadge(tabId, 0);
  });
  return writeChain;
}

// Top-frame commits only: a same-document navigation (SPA route change) or a
// subframe load keeps the tab's existing media relevant. This is `webNavigation`
// rather than `tabs.onUpdated` because the latter reports no URL change on a
// plain reload, which should still clear the list.
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId === 0) reset(details.tabId);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(key(tabId));
});
