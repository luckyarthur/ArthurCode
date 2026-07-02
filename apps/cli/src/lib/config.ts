import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { z } from "zod";
import { debugLog } from "./debug-log";

// A tiny JSON config in the user's config dir, so preferences (just the chosen
// theme for now) survive across runs. XDG-respecting: $XDG_CONFIG_HOME if set,
// else ~/.config. One file, read once on startup and rewritten on change — no
// watching, no schema migration, deliberately minimal.
const CONFIG_DIR = join(
  process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
  "litecode",
);
export const CONFIG_FILE = join(CONFIG_DIR, "config.json");

// The persisted OAuth session: the tokens from the Clerk PKCE exchange plus a
// little user info for display. `expiresAt` is epoch ms — when it passes, the
// access token is refreshed with the refresh token (see lib/auth.ts). Every
// field is validated on read so a truncated/hand-edited file degrades to
// "signed out" rather than crashing.
const authSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string().optional(),
  expiresAt: z.number().optional(),
  user: z
    .object({
      id: z.string(),
      email: z.string().optional(),
      name: z.string().optional(),
    })
    .optional(),
});

export type Auth = z.infer<typeof authSchema>;

// The persisted shape. A config file is untrusted external input (hand-editable,
// possibly stale), so every field is optional and validated with Zod rather than
// cast — an unknown value is dropped, not trusted. `theme` is a plain string;
// the theme layer maps it to a known palette (resolveThemeName), so this module
// never needs to know the theme registry. `auth` holds the signed-in session.
const configSchema = z.object({
  theme: z.string().optional(),
  auth: authSchema.optional(),
});

export type Config = z.infer<typeof configSchema>;

// Read + validate the config, returning {} for a missing, unreadable, or invalid
// file. Never throws — a bad config must not stop the app from starting.
export function readConfig(): Config {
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
// persistence can never break a user action. The file now holds auth tokens, so
// it's written 0600 (owner-only).
export function writeConfig(patch: Partial<Config>): void {
  try {
    const next = { ...readConfig(), ...patch };
    mkdirSync(dirname(CONFIG_FILE), { recursive: true });
    writeFileSync(CONFIG_FILE, `${JSON.stringify(next, null, 2)}\n`, {
      mode: 0o600,
    });
  } catch (error) {
    debugLog("config write failed", error);
  }
}

// Auth accessors, layered over the generic config store. saveAuth persists the
// session after a login/refresh; clearAuth signs out (writeConfig with auth
// undefined drops the key on the next merge).
export function readAuth(): Auth | undefined {
  return readConfig().auth;
}

export function saveAuth(auth: Auth): void {
  writeConfig({ auth });
}

export function clearAuth(): void {
  writeConfig({ auth: undefined });
}
