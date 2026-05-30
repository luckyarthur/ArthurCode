import { z } from "zod";

// Pure Zod — no Node imports — so this file is safe to import on the remote
// server (which only declares the tool) as well as the CLI (which executes it).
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
