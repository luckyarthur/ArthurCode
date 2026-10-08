import { useState, type RefObject } from "react";
import type { TextareaRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import {
  commandQuery,
  filterCommands,
  parseCommand,
  type Command,
} from "./commands";

interface UseCommandPopoverOptions {
  textareaRef: RefObject<TextareaRenderable | null>;
  // Send a normal chat message (a non-command submit).
  onSubmit: (text: string) => void;
  // Run a chosen command. Optional — without it, command-looking input is sent
  // as a plain message rather than silently dropped.
  onCommand?: (command: Command) => void;
  // When true (e.g. a turn is streaming) the popover stays closed and the
  // textarea behaves like a plain input.
  disabled?: boolean;
  // False while another keyboard layer (a dialog) is on top: the popover's
  // arrow/Enter handling stands down so it can't act behind the dialog.
  active?: boolean;
}

interface UseCommandPopoverResult {
  // The buffer is a "/command" being typed, so the menu is on screen — possibly
  // empty ("no matching commands"). Esc / Ctrl+C dismiss it.
  visible: boolean;
  // Visible *and* has matches: the arrow keys and Enter drive the menu. An empty
  // menu leaves Enter to the textarea, which sends the text as a message.
  open: boolean;
  matches: Command[];
  selectedIndex: number;
  // Mouse wiring for <Popover>.
  onHover: (index: number) => void;
  onSelect: (index: number) => void;
  // Event wiring for <textarea>.
  submit: () => void;
  onContentChange: () => void;
  // Close the popover without submitting (used by the text area's Ctrl+C layer).
  dismiss: () => void;
}

// All of the chat command-palette behaviour: detecting a "/command" being typed,
// filtering it by keyword, keyboard + mouse selection, and dispatching the
// choice. Lifted out of <ChatTextArea> so that component stays a thin
// textarea + popover view. The textarea owns its (uncontrolled) text; we only
// read it through the ref inside the event handlers — never mirrored into state.
export function useCommandPopover({
  textareaRef,
  onSubmit,
  onCommand,
  disabled,
  active = true,
}: UseCommandPopoverOptions): UseCommandPopoverResult {
  // `query` is the in-progress command keyword (null when the buffer isn't a
  // "/..." token); `selected` is the highlighted row.
  const [query, setQuery] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);

  const matches = query === null ? [] : filterCommands(query);
  const visible = !disabled && query !== null;
  const open = visible && matches.length > 0;

  const reset = () => {
    setQuery(null);
    setSelected(0);
  };

  const runCommand = (command: Command) => {
    onCommand?.(command);
    textareaRef.current?.clear();
    reset();
  };

  const submit = () => {
    if (disabled) return;
    const raw = textareaRef.current?.plainText ?? "";
    const text = raw.trim();
    if (!text) return;
    // Popover closed: a command fires only when the raw input is exactly
    // "/<name>" — a trailing space, arguments, or quotes fall through and submit
    // as a normal message (using the trimmed text). When the popover is open,
    // Enter is handled in the keyboard handler below, not here.
    const command = parseCommand(raw);
    if (command && onCommand) {
      onCommand(command);
    } else {
      onSubmit(text);
    }
    textareaRef.current?.clear();
    reset();
  };

  // Recompute the suggestion query on every edit; reset the highlight to the top
  // since the match list may have changed.
  const onContentChange = () => {
    setQuery(commandQuery(textareaRef.current?.plainText ?? ""));
    setSelected(0);
  };

  // While the popover is open the arrow keys and Enter drive it instead of the
  // textarea. useKeyboard handlers run before the focused renderable, so
  // preventDefault() stops the textarea from also moving its cursor or
  // submitting. When closed we bail and the textarea behaves normally (Enter
  // then flows through submit() above). Escape/Ctrl+C are owned by the text
  // area's layer (see chat-text-area.tsx), which calls dismiss().
  //
  // Ownership is decided from the LIVE textarea buffer, not React state.
  // `open`/`matches` lag the buffer by a render, so on a fast type-then-Enter
  // ("/ne" + Enter) the stale state would say "closed", we'd skip
  // preventDefault, and the partial query would submit as a message. Reading the
  // buffer here keeps Enter with the popover regardless.
  useKeyboard((key) => {
    if (!active) return;
    const text = textareaRef.current?.plainText ?? "";
    const q = disabled ? null : commandQuery(text);
    const live = q === null ? [] : filterCommands(q);
    if (live.length === 0) return; // popover not active → textarea handles the key
    const at = Math.min(selected, live.length - 1);
    switch (key.name) {
      // Clamp at the ends rather than wrapping, like a native list: the
      // highlight stops at the first and last command, and <Popover> scrolls to
      // keep it in view.
      case "up":
        key.preventDefault();
        setSelected((i) => Math.max(0, Math.min(i, live.length - 1) - 1));
        break;
      case "down":
        key.preventDefault();
        setSelected((i) => Math.min(live.length - 1, i + 1));
        break;
      case "return":
      case "enter":
      case "kpenter":
      case "linefeed":
        if (key.shift) return; // shift+Enter is a newline — let it through
        key.preventDefault();
        if (live[at]) runCommand(live[at]);
        break;
    }
  });

  return {
    visible,
    open,
    matches,
    selectedIndex: selected,
    onHover: (index) => setSelected(index),
    onSelect: (index) => {
      const command = matches[index];
      if (command) runCommand(command);
    },
    submit,
    onContentChange,
    dismiss: reset,
  };
}
