import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { basename, sep } from "node:path";

// A session belongs to the directory arthurcode was launched from when it
// started (Session.cwd): that's where its file and bash tools ran, and what
// every path in its history refers to. The tools only ever run in *this*
// process's launch directory (ROOT in @arthurcode/ai's tools/workspace.ts), so
// a session can carry on only where it started.

// The directory this process was launched in: what POST /sessions records as a
// new session's cwd, and the root the agent's tools run against.
export const LAUNCH_DIR = process.cwd();

// Resolved once — every session in the list is compared against it.
const REAL_LAUNCH_DIR = realpathSync(LAUNCH_DIR);

// Where a session's directory stands relative to this launch directory.
// "unknown" is a session from before cwd was recorded: it may well be from
// here, so it's neither marked nor held back.
export type SessionPlace = "here" | "elsewhere" | "unknown";

export function sessionPlace(cwd: string | null): SessionPlace {
  if (!cwd) return "unknown";
  if (cwd === LAUNCH_DIR) return "here";
  // Compare real paths, so one directory reached through different symlinks
  // (/tmp and /private/tmp on macOS) still matches. A recorded directory that
  // no longer exists — moved, deleted, or on another machine — can't be this
  // one, which does.
  try {
    return realpathSync(cwd) === REAL_LAUNCH_DIR ? "here" : "elsewhere";
  } catch {
    return "elsewhere";
  }
}

// A directory as the UI shows it in full, with the home directory as ~.
export function displayDirectory(dir: string): string {
  const home = homedir();
  if (dir === home) return "~";
  return dir.startsWith(home + sep) ? `~${dir.slice(home.length)}` : dir;
}

const MAX_PROJECT_NAME = 24;

// The project a directory is, by name: its last segment, cut short so it can't
// crowd a one-line row.
export function projectName(dir: string): string {
  const name = basename(dir) || dir; // basename("/") is ""
  return name.length > MAX_PROJECT_NAME
    ? `${name.slice(0, MAX_PROJECT_NAME - 1)}…`
    : name;
}
