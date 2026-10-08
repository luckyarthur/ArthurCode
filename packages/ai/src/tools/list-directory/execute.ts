import { readdir } from "node:fs/promises";
import { executor } from "../executor";
import { resolveWithinCwd } from "../workspace";
import { listDirectory } from "./definition";

export const executeListDirectory = executor(
  listDirectory.inputSchema,
  async (input) => {
    // `path` is always present here: the schema defaults it to "." during the
    // validation executor() performs before calling us.
    const abs = resolveWithinCwd(input.path);
    const dirents = await readdir(abs, { withFileTypes: true });
    const entries = dirents.map((d) => ({
      name: d.name,
      type: d.isDirectory() ? ("dir" as const) : ("file" as const),
    }));
    return { path: input.path, entries };
  },
);
