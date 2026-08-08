import { readFileSync } from "node:fs";
import { join } from "node:path";

// Bun auto-loads `.env` from the *current working directory*. That's wrong for a
// linked binary: `arthurcode` is launched from whatever project the user is
// working in, so the CLI's own configuration (CLERK_*, CLI_THEME, NO_PROXY)
// would silently vanish the moment you run it outside this repo.
//
// So load the CLI package's own .env explicitly, anchored to this file rather
// than the cwd — the same trick debug-log.ts uses for its log path. Real
// environment variables always win; this only fills in what isn't already set,
// so `CLERK_ISSUER=… arthurcode` and the cwd's own .env both still override it.
//
// Imported for its side effect, and imported *first* in index.tsx: ES module
// evaluation follows import order, so this runs before any module that reads
// process.env at load time.
const ENV_FILE = join(import.meta.dir, "..", "..", ".env");

function loadPackageEnv(): void {
  let text: string;
  try {
    text = readFileSync(ENV_FILE, "utf8");
  } catch {
    return; // no .env shipped/created — nothing to fill in
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!key || key in process.env) continue; // never clobber the real env
    let value = trimmed.slice(eq + 1).trim();
    const quoted =
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"));
    if (quoted && value.length >= 2) value = value.slice(1, -1);
    process.env[key] = value;
  }
}

loadPackageEnv();
