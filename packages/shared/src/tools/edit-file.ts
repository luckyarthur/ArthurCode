import { z } from "zod";

// Shared schema for the `edit_file` tool. A targeted find-and-replace within an
// existing file. `old_string` must match exactly; it must be unique unless
// `replace_all` is set.
export const editFileInputSchema = z.object({
  path: z
    .string()
    .describe("File path relative to the working directory."),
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
