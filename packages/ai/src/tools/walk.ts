// Walking the working directory, shared by the search tools (grep, glob) so
// they agree on what is worth looking at. Executor-side only: it imports
// node:fs, so no definition may import it.

import { readdir } from "node:fs/promises";
import { join } from "node:path";

// Directories never worth searching: dependencies and build output. Hidden
// entries (.git, .next, .env, …) are skipped separately, by their leading dot.
const SKIP_DIRS = new Set(["node_modules", "dist", "build"]);

// Every regular file at or below `dir`, depth-first, in name order so results
// are stable from run to run. Symlinks are skipped, not followed: following one
// could leave the working directory or loop forever.
export async function* walk(dir: string): AsyncGenerator<string> {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) {
    if (entry.name.startsWith(".")) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* walk(full);
    } else if (entry.isFile()) {
      yield full;
    }
  }
}
