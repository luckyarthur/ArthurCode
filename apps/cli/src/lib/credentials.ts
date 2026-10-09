import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { CONFIG_DIR, migrateLegacyConfigDir } from "./config";
import { debugLog } from "./debug-log";

// The persisted sign-in session, kept in its own owner-only file — separate from
// the theme config so secrets never share a file (or permissions) with plain
// preferences. lib/auth reads/writes this through the accessors below.
export const CREDENTIALS_FILE = join(CONFIG_DIR, "credentials.json");

// `expiresAt` is epoch ms; when it passes, lib/auth refreshes with the refresh
// token. Every field is validated on read, so a truncated or hand-edited file
// degrades to "signed out" rather than crashing.
const credentialsSchema = z.object({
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

export type Credentials = z.infer<typeof credentialsSchema>;

// The current session, or undefined when signed out (missing, unreadable, or
// invalid file). Never throws.
export function readCredentials(): Credentials | undefined {
  migrateLegacyConfigDir(); // no-op after the first call
  try {
    const parsed = credentialsSchema.safeParse(
      JSON.parse(readFileSync(CREDENTIALS_FILE, "utf8")),
    );
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined; // no file yet, or unreadable/malformed JSON
  }
}

// Persist the session owner-only (0600). writeFileSync's `mode` only applies
// when it creates the file, so chmod after to enforce 0600 even if the file
// already existed with looser bits. Best-effort: a failure is logged, not
// thrown, so it can't break a login.
export function saveCredentials(credentials: Credentials): void {
  try {
    // Owner-only when we create it (an existing directory keeps its mode): the
    // file is 0600 regardless, this just keeps its name out of sight too.
    mkdirSync(dirname(CREDENTIALS_FILE), { recursive: true, mode: 0o700 });
    writeFileSync(
      CREDENTIALS_FILE,
      `${JSON.stringify(credentials, null, 2)}\n`,
      { mode: 0o600 },
    );
    chmodSync(CREDENTIALS_FILE, 0o600);
  } catch (error) {
    debugLog("credentials write failed", error);
  }
}

// Sign out by removing the file entirely (no empty artifact left behind).
export function clearCredentials(): void {
  try {
    rmSync(CREDENTIALS_FILE, { force: true });
  } catch (error) {
    debugLog("credentials clear failed", error);
  }
}
