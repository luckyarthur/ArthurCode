import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// OpenTUI takes over the whole terminal (raw mode + the alternate screen
// buffer), so anything written to stdout/stderr — console.log / console.error —
// scribbles escape codes across the rendered UI and corrupts it. Route debug
// output to a file instead and watch it from a second terminal:
//
//   tail -f apps/cli/debug.log
//
// Anchored to the cli app dir (not cwd) so the path is stable regardless of how
// the process is launched — mirrors apps/server/src/usage-log.ts — and matched
// by the root .gitignore `*.log` rule so it stays local and is never committed.
export const DEBUG_LOG_FILE = join(import.meta.dir, "..", "..", "debug.log");

// Synchronous drop-in for console.log. Sync (not async) so call sites read like
// console.log — `debugLog("state", value)` — without leaving a floating promise,
// which this repo forbids. Strings pass through as-is; everything else goes
// through Bun.inspect so objects/arrays render readably instead of "[object
// Object]".
export function debugLog(...args: unknown[]): void {
  const line = args
    .map((arg) => (typeof arg === "string" ? arg : Bun.inspect(arg)))
    .join(" ");
  try {
    appendFileSync(DEBUG_LOG_FILE, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // No safe fallback inside a TUI: console.error would corrupt the very
    // terminal we're keeping clean. A debug line failing to write must never
    // take down the app, so swallow it.
  }
}

// Truncate the log. Call once at startup (e.g. from index.tsx) if you want a
// fresh file per run instead of appending across runs.
export function clearDebugLog(): void {
  try {
    writeFileSync(DEBUG_LOG_FILE, "");
  } catch {
    // Same rationale as debugLog: a debug helper must never throw.
  }
}
