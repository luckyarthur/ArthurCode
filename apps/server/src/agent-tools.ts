import { tool, type ToolSet } from 'ai'
import {
  readFileToolDef,
  writeFileToolDef,
  editFileToolDef,
  listDirectoryToolDef,
} from '@arthurcode/agent-tools'

// The coding-agent tool set as the server sees it: schema only, NO `execute`. A
// tool without `execute` is never run here — the SDK streams the call to the CLI
// as a `tool-<name>` UIMessage part, the CLI runs it against the user's
// filesystem, and the result comes back on the next request. This is what keeps
// the remote (filesystem-less) server from ever touching a file.
//
// The shared `*ToolDef`s are the single source of truth for names and shapes; we
// spell out one `tool()` per entry (rather than mapping over the record) so each
// schema reaches `tool()` as a concrete type — passing them as a union collapses
// inference to `FlexibleSchema<never>`. Keys are the wire tool names.
export const agentTools: ToolSet = {
  [readFileToolDef.name]: tool({
    description: readFileToolDef.description,
    inputSchema: readFileToolDef.inputSchema,
    outputSchema: readFileToolDef.outputSchema,
  }),
  [writeFileToolDef.name]: tool({
    description: writeFileToolDef.description,
    inputSchema: writeFileToolDef.inputSchema,
    outputSchema: writeFileToolDef.outputSchema,
  }),
  [editFileToolDef.name]: tool({
    description: editFileToolDef.description,
    inputSchema: editFileToolDef.inputSchema,
    outputSchema: editFileToolDef.outputSchema,
  }),
  [listDirectoryToolDef.name]: tool({
    description: listDirectoryToolDef.description,
    inputSchema: listDirectoryToolDef.inputSchema,
    outputSchema: listDirectoryToolDef.outputSchema,
  }),
}
