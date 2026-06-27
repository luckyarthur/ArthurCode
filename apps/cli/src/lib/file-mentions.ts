import { readdirSync } from "node:fs";
import { join } from "node:path";

// The "@<path>" mention counterpart to commandQuery. Returns the keyword being
// typed after an "@" at the end of the buffer, or null when the popover should
// stay closed. The "@" is only a mention trigger when:
//   - it is NOT preceded by a word char — `foo@bar` is an email/handle, not a
//     mention (negative lookbehind), and
//   - it is NOT inside an open double-quoted string — `say "see @x` is a quote,
//     not a mention.
// The keyword itself can't contain whitespace, quotes, or another "@" (those end
// the mention), so typing a space — or wrapping it in quotes — closes it.
export function fileMentionQuery(text: string): string | null {
  const match = /(?<!\w)@([^\s"'@]*)$/.exec(text);
  if (!match) return null;
  // match.index is the position of "@" (the lookbehind is zero-width).
  const before = text.slice(0, match.index);
  const openDoubleQuote = (before.match(/"/g) ?? []).length % 2 === 1;
  if (openDoubleQuote) return null;
  return match[1] ?? "";
}

const IGNORED = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  ".cache",
  "generated",
]);

// Relative file paths under `root`, walked once and cached for the session.
// Ignored/hidden directories are skipped (so we never descend into
// node_modules), and the walk is capped so a giant tree can't stall the UI.
let cache: string[] | null = null;

export function listFiles(root: string = process.cwd(), max = 2000): string[] {
  if (cache) return cache;
  const out: string[] = [];
  const readDir = (dir: string) => {
    try {
      return readdirSync(dir, { withFileTypes: true });
    } catch {
      return []; // unreadable directory — skip it
    }
  };
  const walk = (dir: string, prefix: string) => {
    if (out.length >= max) return;
    for (const entry of readDir(dir)) {
      if (out.length >= max) return;
      if (entry.name.startsWith(".") || IGNORED.has(entry.name)) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel);
      else if (entry.isFile()) out.push(rel);
    }
  };
  walk(root, "");
  cache = out;
  return out;
}

// Paths containing the (case-insensitive) keyword, capped for the popover. An
// empty keyword (just "@") lists the first `limit` files.
export function filterFiles(
  files: string[],
  query: string,
  limit = 10,
): string[] {
  const q = query.toLowerCase();
  const matched = q ? files.filter((f) => f.toLowerCase().includes(q)) : files;
  return matched.slice(0, limit);
}
