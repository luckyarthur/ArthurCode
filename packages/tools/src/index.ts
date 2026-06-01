import { z } from "zod";

// Schema entrypoint — the package's "." export. Pure Zod, no Node imports, so it
// is safe to import on the remote (filesystem-less) server, which only declares
// the tools. The CLI's runtime imports these too, to re-validate input before
// executing. This is the single source of truth for tool names and shapes.

/* ----------------------------------- read_file ---------------------------------- */

export const readFileInputSchema = z.object({
  path: z.string().describe("File path relative to the working directory."),
});

export const readFileOutputSchema = z.object({
  path: z.string(),
  content: z.string(),
});

export const readFileToolDef = {
  name: "read_file",
  description:
    "Read the full text contents of a file. The path is relative to the " +
    "working directory; files outside it are not reachable.",
  inputSchema: readFileInputSchema,
  outputSchema: readFileOutputSchema,
};

export type ReadFileInput = z.infer<typeof readFileInputSchema>;
export type ReadFileOutput = z.infer<typeof readFileOutputSchema>;

/* ---------------------------------- write_file ---------------------------------- */

export const writeFileInputSchema = z.object({
  path: z
    .string()
    .describe(
      "File path relative to the working directory. Parent directories are " +
        "created if missing.",
    ),
  content: z.string().describe("Full text content to write to the file."),
});

export const writeFileOutputSchema = z.object({
  path: z.string(),
  bytesWritten: z.number(),
});

export const writeFileToolDef = {
  name: "write_file",
  description:
    "Create a new file or overwrite an existing one with the given content. " +
    "The path is relative to the working directory; files outside it are not " +
    "reachable. Prefer edit_file for changes to an existing file.",
  inputSchema: writeFileInputSchema,
  outputSchema: writeFileOutputSchema,
};

export type WriteFileInput = z.infer<typeof writeFileInputSchema>;
export type WriteFileOutput = z.infer<typeof writeFileOutputSchema>;

/* ----------------------------------- edit_file ---------------------------------- */

// A targeted find-and-replace within an existing file. `old_string` must match
// exactly; it must be unique unless `replace_all` is set.
export const editFileInputSchema = z.object({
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
    .describe("Replace every occurrence instead of requiring a unique match."),
});

export const editFileOutputSchema = z.object({
  path: z.string(),
  replacements: z.number(),
});

export const editFileToolDef = {
  name: "edit_file",
  description:
    "Replace an exact substring in an existing file. The path is relative to " +
    "the working directory; files outside it are not reachable. old_string " +
    "must appear exactly once unless replace_all is true.",
  inputSchema: editFileInputSchema,
  outputSchema: editFileOutputSchema,
};

export type EditFileInput = z.infer<typeof editFileInputSchema>;
export type EditFileOutput = z.infer<typeof editFileOutputSchema>;

/* -------------------------------- list_directory -------------------------------- */

// Lists the immediate entries of a directory (non-recursive). `path` defaults to
// the working directory itself.
export const listDirectoryInputSchema = z.object({
  path: z
    .string()
    .default(".")
    .describe(
      "Directory path relative to the working directory. Defaults to the " +
        "working directory itself.",
    ),
});

export const listDirectoryOutputSchema = z.object({
  path: z.string(),
  entries: z.array(
    z.object({
      name: z.string(),
      type: z.enum(["file", "dir"]),
    }),
  ),
});

export const listDirectoryToolDef = {
  name: "list_directory",
  description:
    "List the immediate files and subdirectories of a directory " +
    "(non-recursive). The path is relative to the working directory; " +
    "directories outside it are not reachable.",
  inputSchema: listDirectoryInputSchema,
  outputSchema: listDirectoryOutputSchema,
};

export type ListDirectoryInput = z.infer<typeof listDirectoryInputSchema>;
export type ListDirectoryOutput = z.infer<typeof listDirectoryOutputSchema>;

/* ------------------------------------ registry ---------------------------------- */

// Keyed by tool name so consumers can iterate the set in one place. Keys are the
// wire names the model emits (and become `tool-<name>` UIMessage parts).
export const fileTools = {
  read_file: readFileToolDef,
  write_file: writeFileToolDef,
  edit_file: editFileToolDef,
  list_directory: listDirectoryToolDef,
} as const;

export type FileToolName = keyof typeof fileTools;
