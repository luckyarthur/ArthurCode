import { SplitBorder } from "../border";
import { useTheme } from "../../lib/theme";

// What the user sent: their text behind a heavy accent rule down the left edge —
// the same bar the input bar uses, so a sent message reads as the prompt it was.
export function UserMessage({ message }: { message: string }) {
  const theme = useTheme();
  return (
    <box
      width="100%"
      border={["left"]}
      borderColor={theme.accent}
      customBorderChars={SplitBorder.customBorderChars}
      paddingX={2}
      paddingY={1}
    >
      <text>{message}</text>
    </box>
  );
}
