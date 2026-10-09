import { readdirSync, type Dirent } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";

// "@path" mentions in the prompt: recognising one at the cursor, and finding the
// files and folders it could name. The popover that uses these lives in
// use-file-mention-popover.

// An "@token" the cursor is in. `start` is the "@", `end` is just past the
// token, and `query` is what's typed between the "@" and the cursor.
export interface MentionMatch {
  start: number;
  end: number;
  query: string;
}

// Characters that end a mention token: whitespace, quotes, and another "@".
const TOKEN_END = /[\s"'`@]/;

// The mention the cursor is in, or null. Every guard is one way an "@" isn't a
// mention:
//   - none before the cursor in this token;
//   - preceded by a word character — `me@example.com` is an address;
//   - escaped — `\@` is a literal at sign;
//   - inside an open double-quoted string — `say "see @x` is a quote.
export function findActiveMention(
  text: string,
  cursor: number,
): MentionMatch | null {
  let start = cursor - 1;
  while (start >= 0 && !TOKEN_END.test(text[start] ?? "")) start -= 1;
  if (start < 0 || text[start] !== "@") return null;

  const before = text[start - 1];
  if (before !== undefined && /[\w\\]/.test(before)) return null;
  const quotes = (text.slice(0, start).match(/"/g) ?? []).length;
  if (quotes % 2 === 1) return null;

  let end = cursor;
  while (end < text.length && !TOKEN_END.test(text[end] ?? "")) end += 1;
  return { start, end, query: text.slice(start + 1, cursor) };
}

// One thing a mention can name. A directory's path ends in "/", so picking it
// leaves "@dir/" in the prompt and the popover carries on inside it.
export interface MentionCandidate {
  path: string;
  directory: boolean;
}

// Never worth offering when searching the whole tree: dependencies, build
// output, and tooling caches. (Hidden entries are skipped by their leading dot.)
// Typing one of these by name still lists it — this only filters the search.
const IGNORED = new Set(["node_modules", "dist", "build", "generated"]);

// How many tree-wide matches to offer, and how many entries the tree index may
// hold — bounds that keep a huge repository from stalling the prompt.
const MAX_SEARCH_RESULTS = 32;
const MAX_INDEXED = 5000;
// How long the tree index is trusted. Short, because the agent creates files:
// one it just wrote should be mentionable seconds later.
const INDEX_TTL_MS = 3000;

function readDir(dir: string): Dirent[] {
  try {
    return readdirSync(dir, { withFileTypes: true });
  } catch {
    return []; // missing or unreadable — nothing to offer
  }
}

// Does `target` stay inside `root`? A mention may never list anything above the
// directory the CLI was launched in — `@../../etc/` offers nothing.
function within(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== ".." && !isAbsolute(rel));
}

function byName(a: MentionCandidate, b: MentionCandidate): number {
  if (a.directory !== b.directory) return a.directory ? -1 : 1;
  return a.path < b.path ? -1 : a.path > b.path ? 1 : 0;
}

// Every file and folder under `root`, skipping hidden entries, IGNORED folders
// and symlinks, up to MAX_INDEXED. Rebuilt when older than INDEX_TTL_MS.
let index: { root: string; builtAt: number; entries: MentionCandidate[] } | null =
  null;

function treeIndex(root: string): MentionCandidate[] {
  if (index && index.root === root && Date.now() - index.builtAt < INDEX_TTL_MS) {
    return index.entries;
  }
  const entries: MentionCandidate[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readDir(dir)) {
      if (entries.length >= MAX_INDEXED) return;
      if (entry.name.startsWith(".") || IGNORED.has(entry.name)) continue;
      const path = `${prefix}${entry.name}`;
      if (entry.isDirectory()) {
        entries.push({ path: `${path}/`, directory: true });
        walk(join(dir, entry.name), `${path}/`);
      } else if (entry.isFile()) {
        entries.push({ path, directory: false });
      }
    }
  };
  walk(root, "");
  index = { root, builtAt: Date.now(), entries };
  return entries;
}

// What `@query` could name, in two passes:
//   1. Direct — the entries of the folder the query points into, whose names
//      start with what follows the last "/" (`src/co` → `src/` entries starting
//      "co"). Read fresh every time. Hidden entries only when the name typed so
//      far starts with a dot.
//   2. Search — only when nothing matches directly: anywhere in the tree whose
//      path contains the query, names that start with it first, capped.
// Case-insensitive. Absolute paths and anything outside `root` offer nothing.
export function mentionCandidates(
  query: string,
  root: string = process.cwd(),
): MentionCandidate[] {
  if (query.startsWith("/") || query.startsWith("~")) return [];
  const slash = query.lastIndexOf("/");
  const folder = query.slice(0, slash + 1);
  const name = query.slice(slash + 1).toLowerCase();
  const dir = resolve(root, folder);
  if (!within(root, dir)) return [];

  const direct: MentionCandidate[] = [];
  for (const entry of readDir(dir)) {
    if (entry.name.startsWith(".") && !name.startsWith(".")) continue;
    // A bare "@" or "src/" lists what you'd want, not node_modules — that
    // shows once you start typing its name.
    if (!name && IGNORED.has(entry.name)) continue;
    if (!entry.name.toLowerCase().startsWith(name)) continue;
    const path = relative(root, join(dir, entry.name)).split(sep).join("/");
    if (entry.isDirectory()) direct.push({ path: `${path}/`, directory: true });
    else if (entry.isFile()) direct.push({ path, directory: false });
  }
  if (direct.length > 0) return direct.sort(byName);

  const q = query.toLowerCase();
  const startsWith: MentionCandidate[] = [];
  const contains: MentionCandidate[] = [];
  for (const entry of treeIndex(root)) {
    const path = entry.path.toLowerCase();
    if (!path.includes(q)) continue;
    const base = path.replace(/\/$/, "").split("/").at(-1) ?? "";
    (base.startsWith(q) ? startsWith : contains).push(entry);
    if (startsWith.length >= MAX_SEARCH_RESULTS) break;
  }
  return [...startsWith, ...contains].slice(0, MAX_SEARCH_RESULTS);
}

// The prompt after picking `candidate` for `mention`: the whole "@token" is
// replaced by "@path". After a file the cursor lands past a space — one added
// if none follows — so typing carries on and the popover closes. After a folder
// it stays at the end of "@dir/", so the popover lists inside it. Returns the
// new text and where the cursor goes.
export function applyMention(
  text: string,
  mention: MentionMatch,
  candidate: MentionCandidate,
): { text: string; cursor: number } {
  const head = text.slice(0, mention.start);
  const after = text.slice(mention.end);
  const inserted = `@${candidate.path}`;
  if (candidate.directory) {
    return { text: head + inserted + after, cursor: head.length + inserted.length };
  }
  const rest = /^\s/.test(after) ? after : ` ${after}`;
  return {
    text: head + inserted + rest,
    cursor: head.length + inserted.length + 1,
  };
}
