import { useEffect, useState, type RefObject } from "react";
import type { TextareaRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { fileMentionQuery, filterFiles, listFiles } from "./file-mentions";

interface UseFileMentionPopoverOptions {
  textareaRef: RefObject<TextareaRenderable | null>;
  // When true (e.g. a turn is streaming) the popover stays closed.
  disabled?: boolean;
  // False while another keyboard layer (a dialog) is on top: the popover's
  // arrow/Enter handling stands down so it can't act behind the dialog.
  active?: boolean;
}

interface UseFileMentionPopoverResult {
  open: boolean;
  items: string[]; // matching file paths
  selectedIndex: number;
  onHover: (index: number) => void;
  onSelect: (index: number) => void;
  onContentChange: () => void;
  // Close without inserting (used by the text area's Ctrl+C/Escape layer).
  dismiss: () => void;
}

// The "@<path>" mention sibling of useCommandPopover: detect an "@" being typed,
// filter the file list by keyword, and on selection replace the typed "@query"
// in the textarea with the chosen path. The textarea owns its (uncontrolled)
// text; we read it through the ref and write back with replaceText().
export function useFileMentionPopover({
  textareaRef,
  disabled,
  active = true,
}: UseFileMentionPopoverOptions): UseFileMentionPopoverResult {
  const [query, setQuery] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  // The file list is walked once (cached in file-mentions) and loaded after
  // mount so the synchronous walk never blocks the first render.
  const [files, setFiles] = useState<string[]>([]);
  useEffect(() => {
    setFiles(listFiles());
  }, []);

  const matches = query === null ? [] : filterFiles(files, query);
  const open = !disabled && matches.length > 0;

  const reset = () => {
    setQuery(null);
    setSelected(0);
  };

  // Replace the active "@query" at the end of the buffer with "@<path> ".
  const insert = (path: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    const text = textarea.plainText;
    const q = fileMentionQuery(text);
    if (q === null) return;
    const head = text.slice(0, text.length - q.length - 1); // drop "@query"
    const next = `${head}@${path} `;
    textarea.replaceText(next);
    textarea.cursorOffset = next.length;
    reset();
  };

  const onContentChange = () => {
    setQuery(fileMentionQuery(textareaRef.current?.plainText ?? ""));
    setSelected(0);
  };

  // Arrow keys + Enter drive the list while it's open; Escape/Ctrl+C are owned by
  // the text area's layer, which calls dismiss().
  //
  // Ownership of the key is decided from the LIVE textarea buffer, not React
  // state. `open`/`matches` lag the buffer by a render, so on a fast
  // type-then-Enter ("@src" + Enter) the stale state would say "closed", we'd
  // skip preventDefault, and the textarea's onSubmit would submit "@src" as a
  // message. Reading the buffer here keeps Enter with the popover regardless.
  useKeyboard((key) => {
    if (!active) return;
    const text = textareaRef.current?.plainText ?? "";
    const q = disabled ? null : fileMentionQuery(text);
    const live = q === null ? [] : filterFiles(files, q);
    if (live.length === 0) return; // popover not active → textarea handles the key
    const at = Math.min(selected, live.length - 1);
    switch (key.name) {
      // Clamp at the ends, like every list in the app.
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
        if (key.shift) return;
        key.preventDefault();
        if (live[at]) insert(live[at]);
        break;
    }
  });

  return {
    open,
    items: matches,
    selectedIndex: selected,
    onHover: (index) => setSelected(index),
    onSelect: (index) => {
      const path = matches[index];
      if (path) insert(path);
    },
    onContentChange,
    dismiss: reset,
  };
}
