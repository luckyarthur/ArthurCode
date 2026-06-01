import { ToolLoopAgent, stepCountIs } from 'ai'
import { chatProvider } from './models'
import { agentTools } from './agent-tools'
import { recordUsage } from './usage-log'

// Instructions that turn the chat into a basic coding agent. The file tools are
// declared schema-only (see agent-tools.ts) and execute on the CLI, against the
// directory the user launched it from; the guardrail there confines every
// operation to that directory, so the model is told nothing outside it is
// reachable.
const INSTRUCTIONS = [
  'You are a coding agent operating inside the user\'s current working directory.',
  'Use the file tools to inspect and modify the project:',
  '- read_file / list_directory to understand the code before changing it,',
  '- write_file to create or overwrite a file,',
  '- edit_file (preferred) for targeted changes to an existing file.',
  'All paths are relative to the working directory, and nothing outside it is',
  'reachable — a path that escapes it is rejected. Read a file before editing it,',
  'and keep edits minimal. Briefly explain what you did after using tools.',
].join('\n')

// Build the chat agent for a turn. Mirrors chatProvider(): the LLM is selected
// at runtime via LLM_PROVIDER, so this is a factory rather than a module-level
// singleton — a ToolLoopAgent only holds settings, so constructing one per turn
// is cheap and keeps the provider swappable without a server restart.
//
// The agent owns the tool loop (read → edit → confirm). Because the file tools
// have no `execute`, each call still streams to the CLI as a `tool-<name>` part
// for client-side execution; the loop continues across requests as the CLI
// resends the tool output, exactly as before — moving from streamText to
// ToolLoopAgent changes the server's authoring, not the wire protocol.
export function chatAgent() {
  const { model, providerOptions } = chatProvider()
  return new ToolLoopAgent({
    model,
    instructions: INSTRUCTIONS,
    tools: agentTools,
    // A coding turn chains many steps (read, edit, read again, …); bound it
    // generously above the default of 20 so a turn can do real work but still
    // terminates.
    stopWhen: stepCountIs(25),
    providerOptions,
    // Fire-and-forget local token audit. totalUsage aggregates every step, so
    // multi-step tool turns are counted in full. recordUsage swallows its own
    // errors, so a failed write never affects the streamed response.
    onFinish: ({ totalUsage }) => {
      recordUsage({
        provider: model.provider,
        model: model.modelId,
        usage: totalUsage,
      })
    },
  })
}
