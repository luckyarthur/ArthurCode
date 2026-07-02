import { TextAttributes } from "@opentui/core";
import { useTheme } from "../lib/theme";

// A small floating list rendered above the prompt — used here for command
// auto-suggestions, but deliberately generic and reusable: it renders `items`
// and highlights `selectedIndex`. It owns no state; the caller drives selection
// (chat-text-area does it from the keyboard and, via the callbacks below, the
// mouse) and decides when to mount it. The highlighted row is the one that will
// run on Enter / click, so it's styled to stand out (inverse colours + a "›"
// marker + bold).
//
// Mouse wheel scrolling comes for free from <scrollbox> when a caller wraps a
// long list in one; only hover and click need wiring, which is what onHover /
// onSelect expose.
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
}

export function Popover({
  items,
  selectedIndex,
  onHover,
  onSelect,
}: PopoverProps) {
  const theme = useTheme();
  if (items.length === 0) return null;

  // Pad every title to the widest one (+2 for the marker column) so the
  // descriptions line up in a tidy second column.
  const labelWidth = Math.max(...items.map((item) => item.title.length)) + 2;

  return (
    <box flexDirection="column" border>
      {items.map((item, index) => {
        const selected = index === selectedIndex;
        return (
          <box
            key={item.title}
            flexDirection="row"
            gap={1}
            paddingX={1}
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
    </box>
  );
}
