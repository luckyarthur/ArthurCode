// Barrel for the shared file-tool schemas. These definitions are the single
// source of truth for the coding-agent tools: the server imports them to declare
// the tools (schema only, no execution) and the CLI imports them to validate
// inputs before executing against the local filesystem.

export * from "./read-file";
export * from "./write-file";
export * from "./edit-file";
export * from "./list-directory";

import { readFileToolDef } from "./read-file";
import { writeFileToolDef } from "./write-file";
import { editFileToolDef } from "./edit-file";
import { listDirectoryToolDef } from "./list-directory";

// Keyed by tool name so both apps can iterate the set in one place. Keys are the
// wire names the model emits (and become `tool-<name>` UIMessage parts).
export const fileTools = {
  read_file: readFileToolDef,
  write_file: writeFileToolDef,
  edit_file: editFileToolDef,
  list_directory: listDirectoryToolDef,
} as const;

export type FileToolName = keyof typeof fileTools;
