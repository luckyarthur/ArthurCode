import { useNavigate } from "react-router";
import { useRenderer } from "@opentui/react";
import { useDialog, type DialogContextValue } from "../components/dialog";
import { useToast, type ToastApi } from "../components/toast";
import { login, logout, type SignedInUser } from "./auth";
import { startUpgrade } from "./billing";

// Slash commands for the chat input. Three pieces live here so adding a command
// is a one-stop edit:
//   1. CommandContext — the capabilities a command may act through.
//   2. COMMANDS       — the registry of what each command does.
//   3. parseCommand   — recognize a command in raw input (recognition only).
//   4. useRunCommand  — wire the live context and run a command at the app layer.
//
// Design note on *where* a command runs: the text area only recognizes a
// command and hands it off (skipping the normal submit). The action itself runs
// in `Command.run` below, invoked via useRunCommand() from the screen — i.e. at
// the layer that actually owns the router and renderer. The input component
// stays decoupled from navigation and app lifecycle.

// Everything a command might need to do its job. A command never reaches for a
// router or renderer directly; it acts through this. Add a field here when a new
// command needs something new — every command receives the same context, so the
// wiring is in exactly one place (useRunCommand).
export interface CommandContext {
  // Go to a route. `/new` uses this to return to Home, which mints a session.
  navigate: ReturnType<typeof useNavigate>;
  // The OpenTUI renderer that owns the terminal. `/exit` tears it down on the
  // way out so the terminal is restored.
  renderer: ReturnType<typeof useRenderer>;
  // Open/close modal dialogs by id. `/sessions` and `/theme` open theirs with
  // `dialog.open("sessions")` / `dialog.open("theme")` — a command names the
  // dialog it wants; it never constructs one.
  dialog: DialogContextValue;
  // Fire toast notifications. `/info` / `/error` / `/success` use this to raise
  // one of each variant.
  toast: ToastApi;
}

export interface Command {
  // The trigger without its leading slash, e.g. "exit" for `/exit`.
  name: string;
  // One line, for a future `/help` and for self-documentation.
  description: string;
  run: (ctx: CommandContext) => void;
}

// The /login browser flow, factored out of the command so it can `await` while
// the command's `run` stays synchronous. Owns its own user feedback: a toast on
// start, then success (with who you signed in as) or the failure reason.
async function signIn(toast: ToastApi): Promise<void> {
  try {
    toast.info("Opening your browser to sign in…");
    const user: SignedInUser = await login();
    const who = user.email ?? user.name ?? "your account";
    toast.success(`Signed in as ${who}`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : "Sign-in failed");
  }
}

// The registry. To add a command, add an entry — nothing else changes.
const COMMANDS: Command[] = [
  {
    name: "new",
    description: "Start a new chat",
    run: ({ navigate }) => {
      // Home is the "new chat" entry point: it mints a session and routes into
      // it. Sending the user there is the whole action.
      navigate("/");
    },
  },
  {
    name: "sessions",
    description: "Browse your chat sessions",
    run: (ctx) => {
      // Name the dialog; the provider renders it. Which component that is, and
      // any data it loads, is the dialog's own concern (see root-layout's
      // registry and sessions-dialog).
      ctx.dialog.open("sessions");
    },
  },
  {
    name: "theme",
    description: "Switch the colour theme",
    run: (ctx) => {
      ctx.dialog.open("theme");
    },
  },
  {
    name: "model",
    description: "Switch the model",
    run: (ctx) => {
      ctx.dialog.open("model");
    },
  },
  {
    name: "mode",
    description: "Switch between build and plan",
    run: (ctx) => {
      ctx.dialog.open("mode");
    },
  },
  {
    name: "upgrade",
    description: "Buy credits",
    run: ({ toast }) => {
      // Async browser flow; startUpgrade owns the toasts. Called as a statement
      // per the repo's no-fire-and-forget rule.
      startUpgrade(toast);
    },
  },
  {
    name: "usage",
    description: "Show credits remaining",
    run: (ctx) => {
      ctx.dialog.open("usage");
    },
  },
  {
    name: "login",
    description: "Sign in with your browser",
    run: ({ toast }) => {
      // Kicks off the async browser flow; signIn owns the toasts. Called as a
      // statement (not void-ed) per the repo's no-fire-and-forget rule.
      signIn(toast);
    },
  },
  {
    name: "logout",
    description: "Sign out",
    run: ({ toast }) => {
      logout();
      toast.info("Signed out.");
    },
  },
  {
    name: "success",
    description: "Show a success toast",
    run: ({ toast }) => {
      toast.success("Success — everything worked.");
    },
  },
  {
    name: "error",
    description: "Show an error toast",
    run: ({ toast }) => {
      toast.error("Error — something went wrong.");
    },
  },
  {
    name: "info",
    description: "Show an info toast",
    run: ({ toast }) => {
      toast.info("Info — just so you know.");
    },
  },
  {
    name: "exit",
    description: "Quit the app",
    run: ({ renderer }) => {
      // Mirror index.tsx's restoreTerminalAndExit: destroy() returns the
      // terminal to a clean state, then we exit explicitly because the
      // background pollers (setInterval) keep the event loop alive, so destroy()
      // alone would leave a half-dead process behind. This is the
      // OpenTUI-sanctioned exit, not a bare process.exit.
      if (!renderer.isDestroyed) renderer.destroy();
      process.exit(0);
    },
  },
];

const REGISTRY = new Map(COMMANDS.map((command) => [command.name, command]));

// Recognize a slash command in raw textarea input. A command matches only when
// the whole input is exactly "/<name>": leading whitespace is ignored, but a
// trailing space, any arguments ("/new foo"), or wrapping quotes ('"/new"') all
// fail the match and return null — letting the caller submit them as an ordinary
// message. That's deliberate: it lets users type or quote the literal command
// name in a sentence without triggering it. (Unknown slash input like "/exitt"
// returns null too.) Recognition only; the caller decides what to do.
export function parseCommand(input: string): Command | null {
  const text = input.trimStart();
  if (!text.startsWith("/")) return null;
  return REGISTRY.get(text.slice(1).toLowerCase()) ?? null;
}

// The auto-suggest counterpart to parseCommand. While the buffer is a single
// "/<keyword>" token still being typed, returns that keyword ("" for a lone
// "/"); returns null otherwise — i.e. when the suggestion popover should be
// hidden. Same shape rules as parseCommand: leading whitespace is ignored, but a
// space (the start of arguments) or any text before the slash ends command mode.
export function commandQuery(input: string): string | null {
  const match = /^\/(\S*)$/.exec(input.trimStart());
  if (!match) return null;
  return match[1] ?? "";
}

// Commands whose name starts with the keyword (case-insensitive). An empty
// keyword (just "/") matches them all. This is the keyword filter behind the
// auto-suggest popover.
//
// A keyword that names a command exactly puts that command first, so it's the
// one highlighted: "/mode" + Enter runs /mode, not /model, which also starts
// with "mode" and comes earlier in the registry. Otherwise registry order (the
// sort is stable).
export function filterCommands(query: string): Command[] {
  const q = query.toLowerCase();
  return COMMANDS.filter((command) =>
    command.name.toLowerCase().startsWith(q),
  ).sort((a, b) => Number(b.name === q) - Number(a.name === q));
}

// Build the command context from the live router + renderer and return a runner.
// Screens hand this to <ChatTextArea onCommand={...}> so execution happens here,
// at the app layer where the context exists, not inside the input component.
export function useRunCommand(): (command: Command) => void {
  const navigate = useNavigate();
  const renderer = useRenderer();
  const dialog = useDialog();
  const toast = useToast();
  return (command) => command.run({ navigate, renderer, dialog, toast });
}
