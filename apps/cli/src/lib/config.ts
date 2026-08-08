import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { debugLog } from "./debug-log";

// A tiny JSON config in the user's config dir, so preferences (just the chosen
// theme for now) survive across runs. XDG-respecting: $XDG_CONFIG_HOME if set,
// else ~/.config. One file, read once on startup and rewritten on change — no
// watching, no schema migration, deliberately minimal.
// Exported so the credentials store (lib/credentials.ts) puts its own file in
// the same dir without duplicating the XDG resolution.
const XDG_BASE = process.env.XDG_CONFIG_HOME || join(homedir(), ".config");
export const CONFIG_DIR = join(XDG_BASE, "lightcode");
export const CONFIG_FILE = join(CONFIG_DIR, "config.json");

// The directory was named "litecode" before the CLI settled on "lightcode".
// Move the old files across on first run so nobody is silently signed out or
// reset to the default theme. Best-effort and silent: if it fails, the worst
// case is re-running /login and re-picking a theme.
//
// Runs lazily (from readConfig / the credentials store) rather than as an import
// side effect, so merely importing this module touches no disk.
const LEGACY_DIR = join(XDG_BASE, "litecode");
let migrated = false;

export function migrateLegacyConfigDir(): void {
  if (migrated) return;
  migrated = true;
  try {
    if (existsSync(CONFIG_DIR) || !existsSync(LEGACY_DIR)) return;
    mkdirSync(CONFIG_DIR, { recursive: true });
    for (const name of ["config.json", "credentials.json"]) {
      const from = join(LEGACY_DIR, name);
      if (!existsSync(from)) continue;
      const to = join(CONFIG_DIR, name);
      renameSync(from, to);
      // credentials.json holds tokens; a moved file must not land with looser
      // bits than saveCredentials would have written.
      if (name === "credentials.json") chmodSync(to, 0o600);
    }
    debugLog("migrated config dir", LEGACY_DIR, "->", CONFIG_DIR);
  } catch (error) {
    debugLog("config dir migration failed", error);
  }
}

// The persisted shape. A config file is untrusted external input (hand-editable,
// possibly stale), so every field is optional and validated with Zod rather than
// cast — an unknown value is dropped, not trusted. `theme` is a plain string;
// the theme layer maps it to a known palette (resolveThemeName), so this module
// never needs to know the theme registry. Session tokens are NOT stored here —
// they live in the owner-only lib/credentials.ts store.
const configSchema = z.object({
  theme: z.string().optional(),
});

export type Config = z.infer<typeof configSchema>;

// Read + validate the config, returning {} for a missing, unreadable, or invalid
// file. Never throws — a bad config must not stop the app from starting.
export function readConfig(): Config {
  migrateLegacyConfigDir();
  try {
    const parsed = configSchema.safeParse(
      JSON.parse(readFileSync(CONFIG_FILE, "utf8")),
    );
    return parsed.success ? parsed.data : {};
  } catch {
    return {}; // no file yet, or unreadable/malformed JSON
  }
}

// Merge a patch into the config and write it back, creating the dir on first
// use. Best-effort: a write failure is logged to the debug file, not thrown, so
// persistence can never break a user action. This file holds only preferences
// (no secrets), so it's written with default permissions.
export function writeConfig(patch: Partial<Config>): void {
  try {
    const next = { ...readConfig(), ...patch };
    mkdirSync(dirname(CONFIG_FILE), { recursive: true });
    writeFileSync(CONFIG_FILE, `${JSON.stringify(next, null, 2)}\n`);
  } catch (error) {
    debugLog("config write failed", error);
  }
}
