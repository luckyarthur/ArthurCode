// Runtime entrypoint — the package's "./runtime" export. Pulls in Node/Bun and
// the cwd guardrail, so ONLY the CLI imports this; the server stays on the "."
// (schemas) export and never loads filesystem code.

import { readFileToolDef } from "./read-file/schema";
import { writeFileToolDef } from "./write-file/schema";
import { editFileToolDef } from "./edit-file/schema";
import { listDirectoryToolDef } from "./list-directory/schema";
import { readFile } from "./read-file/runtime";
import { writeFile } from "./write-file/runtime";
import { editFile } from "./edit-file/runtime";
import { listDirectory } from "./list-directory/runtime";

// One handler per tool name. Each re-validates the model-supplied input against
// the tool's inputSchema before running its executor — the wire is a trust
// boundary (AGENTS.md), so we parse rather than cast. Pairing each schema with
// its executor here keeps `executeTool` a plain dispatch + uniform error path.
const handlers: Record<string, (rawInput: unknown) => Promise<unknown>> = {
  [readFileToolDef.name]: (raw) => readFile(readFileToolDef.inputSchema.parse(raw)),
  [writeFileToolDef.name]: (raw) =>
    writeFile(writeFileToolDef.inputSchema.parse(raw)),
  [editFileToolDef.name]: (raw) => editFile(editFileToolDef.inputSchema.parse(raw)),
  [listDirectoryToolDef.name]: (raw) =>
    listDirectory(listDirectoryToolDef.inputSchema.parse(raw)),
};

// Run a tool by name against the local filesystem and return its output. Throws
// on an unknown tool, a schema-invalid input, or a guardrail/IO failure; the
// caller (SessionChat's onToolCall) turns any throw into a tool output-error so
// the model can see the failure and adapt.
export async function executeTool(
  name: string,
  input: unknown,
): Promise<unknown> {
  const handler = handlers[name];
  if (!handler) throw new Error(`Unknown tool: ${name}`);
  return handler(input);
}
