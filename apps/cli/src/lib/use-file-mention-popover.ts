import { useRef, useState, type RefObject } from "react";
import type { TextareaRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import {
  applyMention,
  findActiveMention,
  mentionCandidates,
  type MentionCandidate,
  type MentionMatch,
} from "./file-mentions";

interface UseFileMentionPopoverOptions {
  textareaRef: RefObject<TextareaRenderable | null>;
  // When true (e.g. the input is disabled) the popover stays closed.
  disabled?: boolean;
  // False while another keyboard layer (a dialog) is on top: the popover's
  // arrow/Enter handling stands down so it can't act behind the dialog.
  active?: boolean;
}

interface UseFileMentionPopoverResult {
  open: boolean;
  items: MentionCandidate[];
  selectedIndex: number;
  onHover: (index: number) => void;
  onSelect: (index: number) => void;
  // Wire to the textarea's onContentChange and onCursorChange: a mention is
  // wherever the cursor is, so moving it can open or close the popover too.
  sync: () => void;
  // Close without inserting (used by the text area's Ctrl+C/Escape layer).
  dismiss: () => void;
}

// The "@path" sibling of useCommandPopover: find the mention the cursor is in,
// offer the files and folders it could name, and on selection replace the
// "@token" in the textarea with the chosen path. Picking a folder keeps the
// popover open, now listing that folder. The textarea owns its (uncontrolled)
// text; we read it through the ref and write back with replaceText().
export function useFileMentionPopover({
  textareaRef,
  disabled,
  active = true,
}: UseFileMentionPopoverOptions): UseFileMentionPopoverResult {
  // The mention and its candidates are worked out together, on each edit or
  // cursor move, rather than per render — listing reads the disk.
  const [state, setState] = useState<{
    mention: MentionMatch;
    items: MentionCandidate[];
  } | null>(null);
  const [selected, setSelected] = useState(0);
  // The query last listed — when it changes, the highlight goes back to the
  // top; a cursor move within the same token keeps it.
  const lastQuery = useRef<string | null>(null);

  const items = state?.items ?? [];
  const open = !disabled && items.length > 0;

  // The live mention, read from the textarea itself rather than React state,
  // which lags the buffer by a render.
  const live = (): MentionMatch | null => {
    const textarea = textareaRef.current;
    if (!textarea || disabled) return null;
    return findActiveMention(textarea.plainText, textarea.cursorOffset);
  };

  const sync = () => {
    const mention = live();
    if (mention?.query !== lastQuery.current) setSelected(0);
    lastQuery.current = mention?.query ?? null;
    setState(mention && { mention, items: mentionCandidates(mention.query) });
  };

  const insert = (candidate: MentionCandidate) => {
    const textarea = textareaRef.current;
    const mention = live();
    if (!textarea || !mention) return;
    const next = applyMention(textarea.plainText, mention, candidate);
    textarea.replaceText(next.text);
    textarea.cursorOffset = next.cursor;
    // A folder leaves "@dir/" under the cursor, so this lists its contents; a
    // file leaves the cursor past the mention, so this closes the popover.
    sync();
  };

  // Arrow keys move the highlight; Enter or Tab picks it. Escape/Ctrl+C are
  // owned by the text area's layer, which calls dismiss().
  //
  // Whether the key is ours is decided from the LIVE buffer, not React state —
  // on a fast type-then-Enter ("@src" + Enter) the state would still say
  // "closed", and the textarea would send "@src" as a message.
  useKeyboard((key) => {
    if (!active) return;
    const mention = live();
    const candidates = mention ? mentionCandidates(mention.query) : [];
    if (candidates.length === 0) return; // not ours — the textarea handles it
    const at = Math.min(selected, candidates.length - 1);
    switch (key.name) {
      // Clamp at the ends, like every list in the app.
      case "up":
        key.preventDefault();
        setSelected((i) => Math.max(0, Math.min(i, candidates.length - 1) - 1));
        break;
      case "down":
        key.preventDefault();
        setSelected((i) => Math.min(candidates.length - 1, i + 1));
        break;
      case "tab":
      case "return":
      case "enter":
      case "kpenter":
      case "linefeed": {
        if (key.shift) return;
        key.preventDefault();
        const candidate = candidates[at];
        if (candidate) insert(candidate);
        break;
      }
    }
  });

  return {
    open,
    items,
    selectedIndex: Math.min(selected, Math.max(0, items.length - 1)),
    onHover: (index) => setSelected(index),
    onSelect: (index) => {
      const candidate = items[index];
      if (candidate) insert(candidate);
    },
    sync,
    dismiss: () => {
      setState(null);
      setSelected(0);
      lastQuery.current = null;
    },
  };
}
