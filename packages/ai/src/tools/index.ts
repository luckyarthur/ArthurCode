import { z } from "zod";
import { tool, type ToolSet } from "ai";

// Server-safe tools entrypoint (the package's "." chain via agent.ts, and the
// "./tools" export). Pure Zod + the AI SDK's tool() wrapper — no Node imports —
// so it is safe to load on the remote (filesystem-less) server, which only
// declares the tools. This registry is the single source of truth for tool
// names and shapes; ./runtime derives each executor's input/output types from
// it, so adding a tool here without adding its executor is a compile error.
//
// None of these tools has `execute`: a tool without `execute` is never run on
// the server — the SDK streams the call to the CLI as a `tool-<name>` UIMessage
// part, the CLI runs it against the user's filesystem (see ./runtime), and the
// result comes back on the next request.
//
// Typed with `satisfies ToolSet` (not an `: ToolSet` annotation, which would
// widen every entry to `Tool` and erase the per-tool input/output types that
// ./runtime's InferToolInput/InferToolOutput need).
export const agentTools = {
  read_file: tool({
    description:
      "Read the full text contents of a file. The path is relative to the " +
      "working directory; files outside it are not reachable.",
    inputSchema: z.object({
      path: z.string().describe("File path relative to the working directory."),
    }),
    outputSchema: z.object({
      path: z.string(),
      content: z.string(),
    }),
  }),

  write_file: tool({
    description:
      "Create a new file or overwrite an existing one with the given content. " +
      "The path is relative to the working directory; files outside it are not " +
      "reachable. Prefer edit_file for changes to an existing file.",
    inputSchema: z.object({
      path: z
        .string()
        .describe(
          "File path relative to the working directory. Parent directories are " +
            "created if missing.",
        ),
      content: z.string().describe("Full text content to write to the file."),
    }),
    outputSchema: z.object({
      path: z.string(),
      bytesWritten: z.number(),
    }),
  }),

  // A targeted find-and-replace within an existing file. `old_string` must
  // match exactly; it must be unique unless `replace_all` is set.
  edit_file: tool({
    description:
      "Replace an exact substring in an existing file. The path is relative to " +
      "the working directory; files outside it are not reachable. old_string " +
      "must appear exactly once unless replace_all is true.",
    inputSchema: z.object({
      path: z.string().describe("File path relative to the working directory."),
      old_string: z
        .string()
        .min(1)
        .describe(
          "Exact text to find. Must be unique in the file unless replace_all is " +
            "true; include surrounding context to make it unique.",
        ),
      new_string: z.string().describe("Text to replace old_string with."),
      replace_all: z
        .boolean()
        .optional()
        .describe(
          "Replace every occurrence instead of requiring a unique match.",
        ),
    }),
    outputSchema: z.object({
      path: z.string(),
      replacements: z.number(),
    }),
  }),

  // Lists the immediate entries of a directory (non-recursive). `path` defaults
  // to the working directory itself.
  list_directory: tool({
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
  }),
} satisfies ToolSet;

export type ToolName = keyof typeof agentTools;
