import { z } from "zod";
import { tool } from "ai";

// Find files by name. grep searches what files say; this finds where files are,
// so the agent can go from "the auth tests" to a list of paths in one call
// instead of walking the tree with list_directory.
export const glob = tool({
  description:
    "Find files whose path matches a glob pattern, e.g. `**/*.test.ts` or " +
    "`src/**/auth*`. Searches recursively from path (the working directory by " +
    "default), skipping hidden files and directories, node_modules, and build " +
    "output. Returns paths relative to the working directory. Use it to locate " +
    "files by name before reading them.",
  inputSchema: z.object({
    pattern: z
      .string()
      .min(1)
      .describe(
        "Glob matched against each file's path relative to `path`: `*` within " +
          "one directory, `**` across directories, `{a,b}` for alternatives. " +
          "`*.ts` matches only files directly in `path`; use `**/*.ts` for any depth.",
      ),
    path: z
      .string()
      .default(".")
      .describe(
        "Directory to search from, relative to the working directory. " +
          "Defaults to the working directory itself.",
      ),
  }),
  outputSchema: z.object({
    files: z.array(z.string()),
    // True when the search stopped at the result cap — narrow the pattern or
    // the path to see the rest.
    truncated: z.boolean(),
  }),
});
