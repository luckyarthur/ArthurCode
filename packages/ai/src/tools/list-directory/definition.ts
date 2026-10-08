import { z } from "zod";
import { tool } from "ai";

// Lists the immediate entries of a directory (non-recursive). `path` defaults to
// the working directory itself.
export const listDirectory = tool({
  description:
    "List the immediate files and subdirectories of a directory " +
    "(non-recursive). The path is relative to the working directory; " +
    "directories outside it are not reachable.",
  inputSchema: z.object({
    path: z
      .string()
      .default(".")
      .describe(
        "Directory path relative to the working directory. Defaults to the " +
          "working directory itself.",
      ),
  }),
  outputSchema: z.object({
    path: z.string(),
    entries: z.array(
      z.object({
        name: z.string(),
        type: z.enum(["file", "dir"]),
      }),
    ),
  }),
});
