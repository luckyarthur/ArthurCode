import { stat } from "node:fs/promises";
import { relative, sep } from "node:path";
import { executor } from "../executor";
import { walk } from "../walk";
import { ROOT, resolveWithinCwd } from "../workspace";
import { glob } from "./definition";

// Bound on what one search hands back to the model, so `**/*` in a large repo
// can't flood its context. Past the cap the result says `truncated` instead.
const MAX_FILES = 200;

// Walks the tree itself (the same walk grep uses) and matches each path, rather
// than letting Bun.Glob scan: scan would descend into node_modules and follow
// the hidden directories this tool promises to skip.
export const executeGlob = executor(glob.inputSchema, async (input) => {
  const abs = resolveWithinCwd(input.path);
  const info = await stat(abs).catch(() => undefined);
  if (!info) throw new Error(`Path not found: ${input.path}`);
  if (!info.isDirectory()) throw new Error(`Not a directory: ${input.path}`);

  const pattern = new Bun.Glob(input.pattern);
  const files: string[] = [];
  for await (const file of walk(abs)) {
    // Globs use forward slashes whatever the platform.
    if (!pattern.match(relative(abs, file).split(sep).join("/"))) continue;
    if (files.length === MAX_FILES) return { files, truncated: true };
    files.push(relative(ROOT, file));
  }
  return { files, truncated: false };
});
