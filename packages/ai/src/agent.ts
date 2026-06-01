import {
  ToolLoopAgent,
  stepCountIs,
  type LanguageModel,
  type LanguageModelUsage,
  type InferAgentUIMessage,
} from "ai";
import { agentTools } from "./tools/index";

// `ai` imports ProviderOptions internally but doesn't re-export it, so derive the
// exact type the agent accepts from ToolLoopAgent's own settings rather than
// reaching into @ai-sdk/provider-utils.
type AgentProviderOptions = NonNullable<
  ConstructorParameters<typeof ToolLoopAgent>[0]
>["providerOptions"];

// Instructions that turn the chat into a basic coding agent. The file tools are
// declared schema-only (see ./tools) and execute on the CLI, against the
// directory the user launched it from; the guardrail there confines every
// operation to that directory, so the model is told nothing outside it is
// reachable.
const INSTRUCTIONS = [
  "You are a coding agent operating inside the user's current working directory.",
  "Use the file tools to inspect and modify the project:",
  "- read_file / list_directory to understand the code before changing it,",
  "- write_file to create or overwrite a file,",
  "- edit_file (preferred) for targeted changes to an existing file.",
  "All paths are relative to the working directory, and nothing outside it is",
  "reachable — a path that escapes it is rejected. Read a file before editing it,",
  "and keep edits minimal. Briefly explain what you did after using tools.",
].join("\n");

// Build the chat agent for a turn. The package owns the instructions, tool set,
// and step bound; the host injects the runtime-selected model + provider options
// and a usage sink. Keeping `model`/`onUsage` injected means this package needs
// no provider SDKs and no database — the server's models.ts and recordUsage stay
// where the API keys and Prisma live.
//
// Because the file tools have no `execute`, each call still streams to the CLI as
// a `tool-<name>` part for client-side execution; the loop continues across
// requests as the CLI resends the tool output.
export function createChatAgent(opts: {
  model: LanguageModel;
  providerOptions?: AgentProviderOptions;
  onUsage?: (usage: LanguageModelUsage) => void;
}) {
  return new ToolLoopAgent({
    model: opts.model,
    instructions: INSTRUCTIONS,
    tools: agentTools,
    // A coding turn chains many steps (read, edit, read again, …); bound it
    // generously above the default of 20 so a turn can do real work but still
    // terminates.
    stopWhen: stepCountIs(25),
    providerOptions: opts.providerOptions,
    // totalUsage aggregates every step, so multi-step tool turns are counted in
    // full. The injected sink decides what to do with it (the server records it).
    onFinish: ({ totalUsage }) => opts.onUsage?.(totalUsage),
  });
}

// The UIMessage type for this agent, with each `tool-<name>` part typed from its
// schemas (derived from `agentTools`, which is why that aggregate must stay
// precisely typed via `satisfies ToolSet`). Consumers type `useChat` and their
// message renderer with this for end-to-end safety.
export type AgentUIMessage = InferAgentUIMessage<
  ReturnType<typeof createChatAgent>
>;
