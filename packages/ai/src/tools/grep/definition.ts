import { z } from "zod";
import { tool } from "ai";

// Search file contents by regular expression. Lets the agent find where
// something is defined or used without reading whole files to look for it.
export const grep = tool({
  description:
    "Search file contents for a regular expression and return each matching " +
    "line with its file path and line number. Searches recursively from path " +
    "(the working directory by default), skipping hidden files and directories, " +
    "node_modules, and build output. Use it to locate code before reading files.",
  inputSchema: z.object({
    pattern: z
      .string()
      .min(1)
      .describe(
        "JavaScript regular expression to search for, e.g. `function\\s+login`.",
      ),
    path: z
      .string()
      .default(".")
      .describe(
        "File or directory to search, relative to the working directory. " +
          "Defaults to the working directory itself.",
      ),
    include: z
      .string()
      .optional()
      .describe(
        "Only search files matching this glob, e.g. `*.ts` or `src/**/*.tsx`. " +
          "A glob without a slash matches the file name in any directory; one " +
          "with a slash matches the path relative to the working directory.",
      ),
    ignore_case: z.boolean().optional().describe("Match case-insensitively."),
  }),
  outputSchema: z.object({
    matches: z.array(
      z.object({
        path: z.string(),
        line: z.number(),
        text: z.string(),
      }),
    ),
    // True when the search stopped at the match cap — narrow the pattern,
    // path, or include glob to see the rest.
    truncated: z.boolean(),
  }),
});
