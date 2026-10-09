import type { ReactNode } from "react";
import type { BorderCharacters } from "@opentui/core";

// Copied from opencode (packages/tui/src/ui/border.ts). `EmptyBorder` blanks
// every edge so a <box> still contributes spacing/structure without painting a
// visible frame; `SplitBorder` keeps everything blank except the vertical edge,
// which it draws with a heavy bar (┃, U+2503) — a single accent rule rather than
// a full box. opencode applies these via a box's `customBorderChars`; the
// `Border` wrapper below packages that for the one place we need it.
export const EmptyBorder = {
  topLeft: "",
  bottomLeft: "",
  vertical: "",
  topRight: "",
  bottomRight: "",
  horizontal: " ",
  bottomT: "",
  topT: "",
  cross: "",
  leftT: "",
  rightT: "",
} satisfies BorderCharacters;

export const SplitBorder = {
  border: ["left" as const, "right" as const],
  customBorderChars: {
    ...EmptyBorder,
    vertical: "┃",
  } satisfies BorderCharacters,
};

// Wraps its children with a single heavy bar down the left edge, in place of a
// full bordered box. Children own their own layout; this only paints the rule
// (in `color`, a theme value, when given) and reserves a column of breathing
// room between the bar and the content.
export function Border({
  children,
  color,
}: {
  children: ReactNode;
  color?: string;
}) {
  return (
    <box
      border={["left"]}
      customBorderChars={SplitBorder.customBorderChars}
      borderColor={color}
      paddingLeft={1}
    >
      {children}
    </box>
  );
}
