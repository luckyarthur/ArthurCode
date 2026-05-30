// Schema entrypoint — the package's "." export. Pure Zod, no Node imports, so it
// is safe for the filesystem-less server to import. The CLI's runtime imports
// these too (to re-validate input before executing). This is the single source
// of truth for tool names and shapes.

export * from "./read-file/schema";
export * from "./write-file/schema";
export * from "./edit-file/schema";
export * from "./list-directory/schema";

import { readFileToolDef } from "./read-file/schema";
import { writeFileToolDef } from "./write-file/schema";
import { editFileToolDef } from "./edit-file/schema";
import { listDirectoryToolDef } from "./list-directory/schema";

// Keyed by tool name so consumers can iterate the set in one place. Keys are the
// wire names the model emits (and become `tool-<name>` UIMessage parts).
export const fileTools = {
  read_file: readFileToolDef,
  write_file: writeFileToolDef,
  edit_file: editFileToolDef,
  list_directory: listDirectoryToolDef,
} as const;

export type FileToolName = keyof typeof fileTools;
