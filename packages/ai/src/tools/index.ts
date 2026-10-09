import type { ToolSet } from "ai";
import { readFile } from "./read-file/definition";
import { writeFile } from "./write-file/definition";
import { editFile } from "./edit-file/definition";
import { listDirectory } from "./list-directory/definition";
import { grep } from "./grep/definition";
import { glob } from "./glob/definition";
import { bash } from "./bash/definition";

// Server-safe tools entrypoint (the package's "." chain via agent.ts, and the
// "./tools" export). Each tool is its own module under ./<name>/, split in two:
//
//   definition.ts — name, description, input/output schemas. Pure Zod + the AI
//                   SDK's tool() wrapper, no Node imports, so the remote
//                   (filesystem-less) server can load it. Collected here.
//   execute.ts    — the implementation, run on the user's machine. Collected in
//                   ./runtime, which only the CLI imports.
//
// This registry is the single source of truth for tool names and shapes;
// ./runtime derives each executor's input/output types from it, so adding a tool
// here without adding its executor is a compile error.
//
// None of these tools has `execute`: a tool without `execute` is never run on
// the server — the SDK streams the call to the CLI as a `tool-<name>` UIMessage
// part, the CLI runs it against the user's filesystem (see ./runtime), and the
// result comes back on the next request.
//
// Typed with `satisfies ToolSet` (not an `: ToolSet` annotation, which would
// widen every entry to `Tool` and erase the per-tool input/output types that
// ./runtime's InferToolOutput needs).
export const agentTools = {
  read_file: readFile,
  write_file: writeFile,
  edit_file: editFile,
  list_directory: listDirectory,
  grep,
  glob,
  bash,
} satisfies ToolSet;

export type ToolName = keyof typeof agentTools;
