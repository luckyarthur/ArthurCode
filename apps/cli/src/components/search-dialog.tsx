import { useEffect, useRef, useState } from "react";
import { TextAttributes, type ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { Dialog, useDialog } from "./dialog";

// A reusable Dialog variant: a titled dialog that always pairs a search bar with
// a filterable list of options in a <scrollbox>. Generic over what an option is
// via SearchOption; the caller supplies the list and an onSelect handler.
//
// Why no real <input> for the search: DialogProvider is modal — while a dialog
// is open it preventDefault()s background keys. useKeyboard handlers still fire,
// so we read keystrokes here and build the query in state, rendering it as text.
// That sidesteps focus juggling entirely: the background prompt never loses
// focus, so it just resumes when the dialog closes.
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
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);

  const filtered = options.filter((option) =>
    option.label.toLowerCase().includes(query.toLowerCase()),
  );

  const choose = (option: SearchOption) => {
    onSelect(option);
    close();
  };

  // Keep the highlighted row visible as the selection moves (wheel scrolling is
  // already native to <scrollbox>; this handles keyboard navigation).
  useEffect(() => {
    const option = filtered[selected];
    if (option) scrollRef.current?.scrollChildIntoView(option.id);
  }, [selected, query]);

  // The dialog reads keys directly (see the note above): arrows + Enter drive the
  // list, Backspace/printable characters edit the query. Escape is left to
  // DialogProvider, which closes the dialog.
  useKeyboard((key) => {
    switch (key.name) {
      case "up":
        if (filtered.length) {
          setSelected((i) => (i - 1 + filtered.length) % filtered.length);
        }
        return;
      case "down":
        if (filtered.length) setSelected((i) => (i + 1) % filtered.length);
        return;
      case "return":
      case "enter":
      case "kpenter":
      case "linefeed": {
        const option = filtered[selected];
        if (option) choose(option);
        return;
      }
      case "backspace":
        setQuery((q) => q.slice(0, -1));
        setSelected(0);
        return;
      case "escape":
        return;
    }
    // Any single printable character extends the query.
    const ch = key.sequence;
    if (ch.length === 1 && !key.ctrl && !key.meta) {
      const code = ch.charCodeAt(0);
      if (code >= 0x20 && code !== 0x7f) {
        setQuery((q) => q + ch);
        setSelected(0);
      }
    }
  });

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
                onMouseOver={() => setSelected(index)}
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
