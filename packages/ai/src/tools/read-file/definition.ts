import { z } from "zod";
import { tool } from "ai";

export const readFile = tool({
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
});
