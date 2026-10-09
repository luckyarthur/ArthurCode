import { useEffect, useReducer, useRef } from "react";
import { TextAttributes, type ScrollBoxRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { Dialog, DIALOG_LAYER, useDialog } from "./dialog";
import { useLayers } from "../lib/layers";
import { useTheme } from "../lib/theme";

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
  // The option in effect right now (the active theme, model, or mode), marked
  // with a ● so it stays findable while the highlight moves elsewhere.
  current?: boolean;
  // Shown dimmed: still selectable, but set apart from the rest (a session
  // from another directory, which opens read-only).
  dimmed?: boolean;
}

interface SearchDialogProps {
  title: string;
  options: SearchOption[];
  onSelect: (option: SearchOption) => void;
  // Fired when the highlighted option changes (arrow keys or hover), including
  // once on mount for the initial highlight. Lets a caller preview the highlight
  // (e.g. the theme picker sets the active theme live) before it's committed via
  // onSelect. Distinct from onSelect, which fires only on Enter/click.
  onHighlight?: (option: SearchOption) => void;
  // Which option to highlight when the dialog opens (by id). Defaults to the
  // first row. Use it to open on the "current" item rather than the top.
  initialSelectedId?: string;
  placeholder?: string;
  emptyText?: string;
}

const MAX_VISIBLE_ROWS = 6;
const CURRENT_MARKER = "●";

export function SearchDialog({
  title,
  options,
  onSelect,
  onHighlight,
  initialSelectedId,
  placeholder = "Search…",
  emptyText = "No matches",
}: SearchDialogProps) {
  const { close } = useDialog();
  const { getTopLayer } = useLayers();
  const theme = useTheme();
  const scrollRef = useRef<ScrollBoxRenderable>(null);
  const queryRef = useRef("");
  // Start the highlight on initialSelectedId if given (only the first render's
  // value is kept — a ref ignores later args), else the first row.
  const selectedRef = useRef(
    Math.max(
      0,
      options.findIndex((option) => option.id === initialSelectedId),
    ),
  );
  const [, repaint] = useReducer((n: number) => n + 1, 0);

  const matching = (query: string) =>
    options.filter((option) =>
      option.label.toLowerCase().includes(query.toLowerCase()),
    );
  const filtered = matching(queryRef.current);
  const highlighted = filtered[selectedRef.current];

  const choose = (option: SearchOption) => {
    onSelect(option);
    close();
  };

  // Keep the highlighted row visible as the selection moves (wheel scrolling is
  // already native to <scrollbox>; this handles keyboard navigation), and notify
  // onHighlight when the highlighted option actually changes. Driving the
  // callback off the rendered highlight — rather than each key/hover handler —
  // means it fires once per change (mount included) and never loops when the
  // preview re-renders us.
  const lastHighlightedId = useRef<string | null>(null);
  useEffect(() => {
    if (highlighted) scrollRef.current?.scrollChildIntoView(highlighted.id);
    const id = highlighted?.id ?? null;
    if (id !== lastHighlightedId.current) {
      lastHighlightedId.current = id;
      if (highlighted) onHighlight?.(highlighted);
    }
  });

  // The dialog reads keys directly: arrows + Enter drive the list,
  // Backspace/printable characters edit the query (held in queryRef). Escape is
  // left to DialogProvider, which closes the dialog. Only while the dialog layer
  // is on top — anything stacked above it owns the keyboard instead.
  useKeyboard((key) => {
    if (getTopLayer() !== DIALOG_LAYER) return;
    const current = matching(queryRef.current);
    switch (key.name) {
      // Clamp at the ends rather than wrapping, like the command menu; the
      // effect above scrolls the highlight into view.
      case "up":
        if (selectedRef.current > 0) {
          selectedRef.current -= 1;
          repaint();
        }
        return;
      case "down":
        if (selectedRef.current < current.length - 1) {
          selectedRef.current += 1;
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
                backgroundColor={
                  isSelected ? theme.selectionBackground : undefined
                }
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
                  width={1}
                  fg={isSelected ? theme.selectionForeground : theme.accent}
                >
                  {option.current ? CURRENT_MARKER : " "}
                </text>
                {/* Two columns, one line: the label takes the room left over
                    and is cut short with an ellipsis, the description sits
                    right-aligned at its full width — so a long session title
                    can't wrap the row or squeeze its date. */}
                <text
                  flexGrow={1}
                  flexShrink={1}
                  wrapMode="none"
                  truncate
                  fg={isSelected ? theme.selectionForeground : undefined}
                  attributes={
                    isSelected
                      ? TextAttributes.BOLD
                      : option.dimmed
                        ? TextAttributes.DIM
                        : undefined
                  }
                >
                  {option.label}
                </text>
                {option.description ? (
                  <text
                    flexShrink={0}
                    marginLeft={1}
                    fg={isSelected ? theme.selectionForeground : undefined}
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
