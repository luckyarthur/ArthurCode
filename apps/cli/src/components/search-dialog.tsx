import { useEffect, useReducer, useRef } from "react";
import { TextAttributes, type ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { Dialog, useDialog } from "./dialog";

// A reusable Dialog variant: a titled dialog that always pairs a search bar with
// a filterable list of options in a <scrollbox>. Generic over what an option is
// via SearchOption; the caller supplies the list and an onSelect handler.
//
// Why the query/selection live in refs, not state: OpenTUI registers the
// useKeyboard handler once, so a handler that accumulates the value into React
// state reads a stale closure and drops keystrokes. The live value belongs in a
// ref (use-command-popover does the same — there the textarea owns it). We bump
// a reducer to repaint after each mutation.
//
// Why no real <input>: DialogProvider is modal — while a dialog is open it
// preventDefault()s background keys. useKeyboard handlers still fire, so we read
// keys here and render the query as text, which also keeps the background
// prompt's focus untouched so it just resumes when the dialog closes.
export interface SearchOption {
  id: string; // unique — used as the React key and for scroll-into-view
  label: string; // shown and searched
  description?: string;
}

interface SearchDialogProps {
  title: string;
  options: SearchOption[];
  onSelect: (option: SearchOption) => void;
  placeholder?: string;
  emptyText?: string;
}

const MAX_VISIBLE_ROWS = 8;

export function SearchDialog({
  title,
  options,
  onSelect,
  placeholder = "Search…",
  emptyText = "No matches",
}: SearchDialogProps) {
  const { close } = useDialog();
  const scrollRef = useRef<ScrollBoxRenderable>(null);
  const queryRef = useRef("");
  const selectedRef = useRef(0);
  const [, repaint] = useReducer((n: number) => n + 1, 0);

  const matching = (query: string) =>
    options.filter((option) =>
      option.label.toLowerCase().includes(query.toLowerCase()),
    );
  const filtered = matching(queryRef.current);

  const choose = (option: SearchOption) => {
    onSelect(option);
    close();
  };

  // Keep the highlighted row visible as the selection moves (wheel scrolling is
  // already native to <scrollbox>; this handles keyboard navigation).
  useEffect(() => {
    const option = filtered[selectedRef.current];
    if (option) scrollRef.current?.scrollChildIntoView(option.id);
  });

  // The dialog reads keys directly: arrows + Enter drive the list,
  // Backspace/printable characters edit the query (held in queryRef). Escape is
  // left to DialogProvider, which closes the dialog.
  useKeyboard((key) => {
    const current = matching(queryRef.current);
    switch (key.name) {
      case "up":
        if (current.length) {
          selectedRef.current =
            (selectedRef.current - 1 + current.length) % current.length;
          repaint();
        }
        return;
      case "down":
        if (current.length) {
          selectedRef.current = (selectedRef.current + 1) % current.length;
          repaint();
        }
        return;
      case "return":
      case "enter":
      case "kpenter":
      case "linefeed": {
        const option = current[selectedRef.current];
        if (option) choose(option);
        return;
      }
      case "backspace":
        queryRef.current = queryRef.current.slice(0, -1);
        selectedRef.current = 0;
        repaint();
        return;
      case "escape":
        return;
    }
    // Any single printable character extends the query.
    const ch = key.sequence;
    if (ch.length === 1 && !key.ctrl && !key.meta) {
      const code = ch.charCodeAt(0);
      if (code >= 0x20 && code !== 0x7f) {
        queryRef.current += ch;
        selectedRef.current = 0;
        repaint();
      }
    }
  });

  const query = queryRef.current;
  const selected = selectedRef.current;

  return (
    <Dialog title={title}>
      <box border paddingX={1} flexDirection="row">
        <text>{query}</text>
        {query.length === 0 ? (
          <text attributes={TextAttributes.DIM}>{placeholder}</text>
        ) : null}
      </box>

      <scrollbox ref={scrollRef} maxHeight={MAX_VISIBLE_ROWS}>
        {filtered.length === 0 ? (
          <text attributes={TextAttributes.DIM}>{emptyText}</text>
        ) : (
          filtered.map((option, index) => {
            const isSelected = index === selected;
            return (
              <box
                key={option.id}
                id={option.id}
                flexDirection="row"
                gap={1}
                paddingX={1}
                backgroundColor={isSelected ? "cyan" : undefined}
                onMouseOver={() => {
                  selectedRef.current = index;
                  repaint();
                }}
                onMouseDown={(event) => {
                  event.preventDefault();
                  choose(option);
                }}
              >
                <text
                  fg={isSelected ? "black" : undefined}
                  attributes={isSelected ? TextAttributes.BOLD : undefined}
                >
                  {option.label}
                </text>
                {option.description ? (
                  <text
                    fg={isSelected ? "black" : undefined}
                    attributes={isSelected ? undefined : TextAttributes.DIM}
                  >
                    {option.description}
                  </text>
                ) : null}
              </box>
            );
          })
        )}
      </scrollbox>
    </Dialog>
  );
}
