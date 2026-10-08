import { readdir, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { executor } from "../executor";
import { MAX_READ_BYTES, ROOT, resolveWithinCwd } from "../workspace";
import { grep } from "./definition";

// Directories never worth searching: dependencies and build output. Hidden
// entries (.git, .next, .env, …) are skipped separately, by their leading dot.
const SKIP_DIRS = new Set(["node_modules", "dist", "build"]);

// Bounds on what one search hands back to the model, so a broad pattern can't
// flood its context. Past the cap the result says `truncated` instead.
const MAX_MATCHES = 100;
const MAX_LINE_CHARS = 300;

// Every regular file at or below `dir`, depth-first. Symlinks are skipped, not
// followed: following one could leave the working directory or loop forever.
async function* walk(dir: string): AsyncGenerator<string> {
  const entries = await readdir(dir, { withFileTypes: true });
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

async function* only(file: string): AsyncGenerator<string> {
  yield file;
}

export const executeGrep = executor(grep.inputSchema, async (input) => {
  const abs = resolveWithinCwd(input.path);
  // Throws on an invalid expression; the message reaches the model as an
  // output-error, so it can correct the pattern and retry.
  const regex = new RegExp(input.pattern, input.ignore_case ? "i" : "");
  const glob = input.include ? new Bun.Glob(input.include) : undefined;
  const matchByName = !input.include?.includes("/");

  const info = await stat(abs).catch(() => undefined);
  if (!info) throw new Error(`Path not found: ${input.path}`);
  const files = info.isDirectory() ? walk(abs) : only(abs);

  const matches: { path: string; line: number; text: string }[] = [];
  for await (const file of files) {
    const path = relative(ROOT, file);
    if (glob && !glob.match(matchByName ? basename(file) : path)) continue;

    const handle = Bun.file(file);
    if (handle.size > MAX_READ_BYTES) continue;
    const content = await handle.text();
    if (content.includes("\0")) continue; // binary

    for (const [index, line] of content.split(/\r?\n/).entries()) {
      if (!regex.test(line)) continue;
      if (matches.length === MAX_MATCHES) return { matches, truncated: true };
      matches.push({ path, line: index + 1, text: line.slice(0, MAX_LINE_CHARS) });
    }
  }
  return { matches, truncated: false };
});
