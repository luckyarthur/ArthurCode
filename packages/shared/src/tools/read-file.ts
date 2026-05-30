import { z } from "zod";

// Shared schema for the `read_file` tool. Pure Zod — no Node imports — so the
// same definition is safe to import on the remote server (which only declares
// the tool) and in the CLI (which executes it against the local filesystem).
export const readFileInputSchema = z.object({
  path: z
    .string()
    .describe("File path relative to the working directory."),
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
