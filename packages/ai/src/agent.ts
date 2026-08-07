import {
  ToolLoopAgent,
  stepCountIs,
  type LanguageModelUsage,
  type ToolLoopAgentSettings,
} from "ai";
import { agentTools } from "./tools/index";
import { resolveModel } from "./provider";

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
// step bound, and — via ./provider — which model a `modelId` maps to; the host
// injects only the model id and a usage sink, so it never touches provider SDKs
// (recordUsage and Prisma stay on the server).
//
// Taking `modelId` rather than a built model is what lets a user-chosen model
// travel as a single string from the CLI's picker, through the request body, to
// here. An unknown id throws from resolveModel.
//
// Because the file tools have no `execute`, each call still streams to the CLI as
// a `tool-<name>` part for client-side execution; the loop continues across
// requests as the CLI resends the tool output.
export function createChatAgent(opts: {
  modelId: string;
  onUsage?: (usage: LanguageModelUsage) => void;
}) {
  const { model, providerOptions } = resolveModel(opts.modelId);
  return new ToolLoopAgent({
    model,
    instructions: INSTRUCTIONS,
    tools: agentTools,
    // A coding turn chains many steps (read, edit, read again, …); bound it
    // generously above the default of 20 so a turn can do real work but still
    // terminates.
    stopWhen: stepCountIs(25),
    providerOptions: providerOptions as ToolLoopAgentSettings["providerOptions"],
    // totalUsage aggregates every step, so multi-step tool turns are counted in
    // full. The injected sink decides what to do with it (the server records it).
    onFinish: ({ totalUsage }) => opts.onUsage?.(totalUsage),
  });
}
