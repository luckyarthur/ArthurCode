import { useEffect, useRef } from "react";
import { TextAttributes, type ScrollBoxRenderable } from "@opentui/core";
import { useTheme } from "../lib/theme";

// A small floating list rendered above the prompt — used for command
// auto-suggestions and @-file mentions, but deliberately generic: it renders
// `items` and highlights `selectedIndex`. It owns no selection state; the caller
// drives it (from the keyboard and, via the callbacks below, the mouse) and
// decides when to mount it. The highlighted row is the one that will run on
// Enter / click, so it's styled to stand out (inverse colours + a "›" marker +
// bold).
//
// The list scrolls inside a fixed-height window of at most `maxVisible` rows,
// and the highlight is kept in view as it moves — the behaviour a browser gives
// a focused <select> for free, written out by hand for the terminal. The panel
// is opaque (theme.surface), so a caller can float it over other content.
export interface PopoverItem {
  title: string;
  description?: string;
}

export interface PopoverProps {
  items: PopoverItem[];
  selectedIndex: number;
  // Pointer moved onto a row — use it to move the highlight to `index`.
  onHover?: (index: number) => void;
  // A row was clicked — `index` is the chosen item.
  onSelect?: (index: number) => void;
  // Shown as a single dimmed row when `items` is empty, so the list doesn't
  // silently vanish mid-typing. Without it an empty popover renders nothing.
  emptyText?: string;
  // The most rows shown at once; longer lists scroll.
  maxVisible?: number;
}

export function Popover({
  items,
  selectedIndex,
  onHover,
  onSelect,
  emptyText,
  maxVisible = 8,
}: PopoverProps) {
  const theme = useTheme();
  const scrollRef = useRef<ScrollBoxRenderable>(null);
  const visibleRows = Math.max(1, Math.min(items.length, maxVisible));

  // Keep the highlighted row inside the window. Moving above the top scrolls up
  // to it; moving past the last visible row (scrollTop + visibleRows - 1)
  // scrolls down just far enough. A reset to 0 (new query) lands back at the top.
  useEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    if (selectedIndex < scroll.scrollTop) {
      scroll.scrollTop = selectedIndex;
    } else if (selectedIndex > scroll.scrollTop + visibleRows - 1) {
      scroll.scrollTop = selectedIndex - visibleRows + 1;
    }
  }, [selectedIndex, visibleRows]);

  if (items.length === 0) {
    if (!emptyText) return null;
    return (
      <box border paddingX={1} backgroundColor={theme.surface}>
        <text attributes={TextAttributes.DIM}>{emptyText}</text>
      </box>
    );
  }

  // Pad every title to the widest one (+2 for the marker column) so the
  // descriptions line up in a tidy second column.
  const labelWidth = Math.max(...items.map((item) => item.title.length)) + 2;

  return (
    <box border backgroundColor={theme.surface}>
      <scrollbox ref={scrollRef} height={visibleRows}>
        {items.map((item, index) => {
          const selected = index === selectedIndex;
          return (
            <box
              key={item.title}
              flexDirection="row"
              gap={1}
              paddingX={1}
              height={1}
              overflow="hidden"
              backgroundColor={selected ? theme.selectionBackground : undefined}
              onMouseOver={onHover ? () => onHover(index) : undefined}
              onMouseDown={
                onSelect
                  ? (event) => {
                      // Keep focus on the textarea — the click selects, it
                      // shouldn't blur the input the user is typing into.
                      event.preventDefault();
                      onSelect(index);
                    }
                  : undefined
              }
            >
              <text
                width={labelWidth}
                flexShrink={0}
                fg={selected ? theme.selectionForeground : theme.accent}
                attributes={selected ? TextAttributes.BOLD : undefined}
              >
                {(selected ? "› " : "  ") + item.title}
              </text>
              {item.description ? (
                <text
                  fg={selected ? theme.selectionForeground : undefined}
                  attributes={selected ? undefined : TextAttributes.DIM}
                >
                  {item.description}
                </text>
              ) : null}
            </box>
          );
        })}
      </scrollbox>
    </box>
  );
}
