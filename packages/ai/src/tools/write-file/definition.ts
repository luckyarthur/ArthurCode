import { z } from "zod";
import { tool } from "ai";

export const writeFile = tool({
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
});
