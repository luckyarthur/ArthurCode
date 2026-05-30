import { z } from "zod";

// Shared schema for the `list_directory` tool. Lists the immediate entries of a
// directory (non-recursive). `path` defaults to the working directory itself.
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
