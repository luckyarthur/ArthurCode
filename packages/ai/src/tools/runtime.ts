// Runtime entrypoint — the package's "./tools/runtime" export. Pulls in every
// tool's execute.ts, and with them Node/Bun and the cwd guardrail, so ONLY the
// CLI imports this (transitively, via the chat hook in ../react); the server
// stays on "." / "./tools" (definitions) and never loads filesystem code.

import type { InferToolOutput } from "ai";
import { agentTools, type ToolName } from "./index";
import { executeReadFile } from "./read-file/execute";
import { executeWriteFile } from "./write-file/execute";
import { executeEditFile } from "./edit-file/execute";
import { executeListDirectory } from "./list-directory/execute";
import { executeGrep } from "./grep/execute";
import { executeGlob } from "./glob/execute";
import { executeBash, killRunningCommands } from "./bash/execute";

type ToolOutput<K extends ToolName> = InferToolOutput<(typeof agentTools)[K]>;

// The completeness guarantee: the mapped type requires exactly one executor per
// registry entry, returning the output shape the tool declares. Add a tool to
// `agentTools` and forget (or mis-type) its executor → compile error here.
const executors: {
  [K in ToolName]: (rawInput: unknown) => Promise<ToolOutput<K>>;
} = {
  read_file: executeReadFile,
  write_file: executeWriteFile,
  edit_file: executeEditFile,
  list_directory: executeListDirectory,
  grep: executeGrep,
  glob: executeGlob,
  bash: executeBash,
};

// Cut short any tool calls still running, because the turn was stopped. Only a
// bash command can run long enough to matter — the file tools finish in
// milliseconds — and a killed one completes at once, so the chat isn't left
// waiting on a result nobody will use.
export function stopRunningTools(): void {
  killRunningCommands();
}

function isToolName(name: string): name is ToolName {
  return name in executors;
}

// Run a tool by name on the user's machine and return its output. Throws on an
// unknown tool, a schema-invalid input, or a guardrail/IO failure; the caller
// (the chat hook's onToolCall) turns any throw into a tool output-error so the
// model can see the failure and adapt.
export async function executeTool(
  name: string,
  input: unknown,
): Promise<unknown> {
  if (!isToolName(name)) throw new Error(`Unknown tool: ${name}`);
  return executors[name](input);
}
