import {
  ToolLoopAgent,
  stepCountIs,
  type LanguageModelUsage,
  type ToolLoopAgentSettings,
} from "ai";
import { agentTools } from "./tools/index";
import { resolveModel } from "./provider";
import { DEFAULT_MODE_ID, getMode, modes } from "./modes";

// Instructions common to every mode. The tools are declared schema-only (see
// ./tools) and execute on the CLI, against the directory the user launched it
// from; the guardrail there confines every file-tool path to that directory, so
// the model is told nothing outside it is reachable. bash (build mode only) is
// the exception the guardrail can't cover — a command is not a path — so build
// mode's instructions tell it to stay inside. What the agent may actually *do* is
// per-mode and appended below (see ./modes).
const BASE_INSTRUCTIONS = [
  "You are a coding agent operating inside the user's current working directory.",
  "Use read_file, list_directory, and grep to understand the code before",
  "answering — grep to find where something lives, read_file to read it.",
  "All paths are relative to the working directory, and nothing outside it is",
  "reachable — a path that escapes it is rejected. Briefly explain what you did",
  "after using tools.",
].join("\n");

// Build the chat agent for a turn. The package owns the instructions, tool set,
// step bound, and — via ./provider — which model a `modelId` maps to; the host
// injects only the model id and a usage sink, so it never touches provider SDKs
// (recordUsage and Prisma stay on the server).
//
// Taking `modelId` and `modeId` rather than a built model and a tool set is what
// lets the user's choices travel as two strings from the CLI's pickers, through
// the request body, to here. Unknown ids throw (resolveModel / getMode).
//
// The mode decides which tools exist for the turn. Filtering here — where the
// agent is constructed — is the only place that works: a tool the model was
// never offered can't be called or planned around, whereas refusing to execute
// it on the client would still let the model believe it had the capability.
//
// Because the file tools have no `execute`, each call still streams to the CLI as
// a `tool-<name>` part for client-side execution; the loop continues across
// requests as the CLI resends the tool output.
export function createChatAgent(opts: {
  modelId: string;
  modeId?: string;
  onUsage?: (usage: LanguageModelUsage) => void;
}) {
  const { model, providerOptions } = resolveModel(opts.modelId);
  const modeId = opts.modeId ?? DEFAULT_MODE_ID;
  const mode = getMode(modeId);
  if (!mode) {
    throw new Error(
      `Unknown mode "${modeId}". Available modes: ${modes.map((m) => m.id).join(", ")}.`,
    );
  }
  // Indexing agentTools by the mode's names means a name that isn't a real tool
  // fails to compile, so a mode can't silently grant nothing.
  const tools = Object.fromEntries(
    mode.tools.map((name) => [name, agentTools[name]]),
  );
  return new ToolLoopAgent({
    model,
    instructions: `${BASE_INSTRUCTIONS}\n\n${mode.instructions}`,
    tools,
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
