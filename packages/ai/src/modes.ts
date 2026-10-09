// The modes the agent can run in. A mode is just two things: which tools the
// agent is handed, and what it's told about them. Restricting the tool set is
// what actually changes behaviour — a model that was never offered write_file
// can't plan around having it — so the tool list here is the contract, and the
// instructions only explain it.
//
// Metadata only, like ./models: no SDK imports, so the CLI can read this for the
// mode picker without pulling the agent or its tools into the TUI. The names
// below are checked against the real tool set where the agent is built
// (./agent.ts), so a typo here is a compile error rather than a silent no-op.
//
// Add a mode by appending an entry — a review mode, a test mode, a docs mode.
// Nothing else changes.

export type ToolName =
  | "read_file"
  | "list_directory"
  | "grep"
  | "glob"
  | "write_file"
  | "edit_file"
  | "bash";

export interface ModeInfo {
  id: string;
  label: string;
  // One line, shown beside the mode in the picker.
  description: string;
  // Exactly the tools the agent gets. Order is irrelevant.
  tools: readonly ToolName[];
  // Appended to the base instructions, so the model knows what it can do.
  instructions: string;
}

export const modes = [
  {
    id: "build",
    label: "Build",
    description: "Read, edit, and run commands",
    tools: [
      "read_file",
      "list_directory",
      "grep",
      "glob",
      "write_file",
      "edit_file",
      "bash",
    ],
    instructions: [
      "You may modify the project: write_file to create or overwrite a file,",
      "edit_file (preferred) for targeted changes to an existing one. Read a file",
      "before editing it, and keep edits minimal.",
      "bash runs a shell command in the working directory — use it to run tests,",
      "builds, and type checks, and to verify your changes. Keep commands inside",
      "the working directory, and never run anything destructive (deleting files",
      "you did not create, force-pushing, rewriting git history) unless the user",
      "asked for exactly that.",
    ].join("\n"),
  },
  {
    id: "plan",
    label: "Plan",
    description: "Read-only — analyse without changing anything",
    tools: ["read_file", "list_directory", "grep", "glob"],
    instructions: [
      "You are in plan mode: you have no tools that modify the project, and you",
      "must not ask the user to run changes on your behalf. Read and search as",
      "much as you need, then answer with analysis — an explanation, a review, or",
      "a concrete plan someone could follow. Being unable to edit is the point,",
      "not an obstacle to work around.",
    ].join("\n"),
  },
] as const satisfies readonly ModeInfo[];

export type ModeId = (typeof modes)[number]["id"];

// What a session starts in.
export const DEFAULT_MODE_ID: ModeId = "build";

// Look up a mode by id, or undefined when unknown.
export function getMode(id: string): ModeInfo | undefined {
  return modes.find((mode) => mode.id === id);
}
