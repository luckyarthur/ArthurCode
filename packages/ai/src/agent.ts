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
//
// The efficiency rules matter more here than in a server-side loop: tools run on
// the CLI, so every round of tool calls is another request (and another
// charge). Calls made together in one step run together and cost one round.
const BASE_INSTRUCTIONS = [
  "You are a coding agent operating inside the user's current working directory.",
  "Understand the code before answering: glob to find files by name, grep to",
  "find where something is defined or used, read_file to read it, and",
  "list_directory to see what a folder holds. All paths are relative to the",
  "working directory, and nothing outside it is reachable — a path that escapes",
  "it is rejected.",
  "",
  "Work efficiently — each round of tool calls is a separate request:",
  "- Call tools in parallel whenever they don't depend on each other: read the",
  "  five files you need in one step, not one per step.",
  "- Narrow with glob or grep before reading, instead of reading files to look",
  "  for something.",
  "- Don't re-read a file you've already read in this conversation unless it",
  "  may have changed since.",
  "",
  "Briefly explain what you did after using tools.",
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
  // The absolute directory the session's CLI runs in (recorded when the session
  // was created). Told to the model so absolute paths in tool output — a stack
  // trace, `pwd` — make sense; tool paths stay relative either way.
  cwd?: string | null;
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
    instructions: [
      BASE_INSTRUCTIONS,
      opts.cwd ? `The working directory is ${opts.cwd}.` : undefined,
      mode.instructions,
    ]
      .filter(Boolean)
      .join("\n\n"),
    tools,
    // A backstop only. The tools have no `execute`, so a request ends at the
    // first step that calls one, and the turn's loop runs on the CLI, one
    // request per step — that's where a turn is bounded (MAX_TURN_STEPS in
    // ./react).
    stopWhen: stepCountIs(25),
    providerOptions: providerOptions as ToolLoopAgentSettings["providerOptions"],
    // totalUsage aggregates every step, so multi-step tool turns are counted in
    // full. The injected sink decides what to do with it (the server records it).
    onFinish: ({ totalUsage }) => opts.onUsage?.(totalUsage),
  });
}
