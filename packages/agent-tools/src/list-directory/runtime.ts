import { readdir } from "node:fs/promises";
import type { ListDirectoryInput, ListDirectoryOutput } from "./schema";
import { resolveWithinCwd } from "../cwd";

export async function listDirectory(
  input: ListDirectoryInput,
): Promise<ListDirectoryOutput> {
  // `path` is always present here: the schema defaults it to "." and the
  // dispatcher re-parses input through that schema before calling us.
  const abs = resolveWithinCwd(input.path);
  const dirents = await readdir(abs, { withFileTypes: true });
  const entries = dirents.map((d) => ({
    name: d.name,
    type: d.isDirectory() ? ("dir" as const) : ("file" as const),
  }));
  return { path: input.path, entries };
}
