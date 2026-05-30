import { z } from "zod";

// Shared schema for the `write_file` tool. Creates or overwrites a file.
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
