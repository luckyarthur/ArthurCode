import { SplitBorder } from "../border";
import { modeAccent, useTheme } from "../../lib/theme";

// What the user sent: their text behind a heavy rule down the left edge — the
// same bar the input bar uses, in the colour of the mode it was sent in, so a
// sent message reads as the prompt it was and a plan-mode question stands apart
// from a build-mode instruction.
export function UserMessage({
  message,
  modeId,
}: {
  message: string;
  modeId?: string;
}) {
  const theme = useTheme();
  return (
    <box
      width="100%"
      border={["left"]}
      borderColor={modeAccent(theme, modeId)}
      customBorderChars={SplitBorder.customBorderChars}
      paddingX={2}
      paddingY={1}
    >
      <text>{message}</text>
    </box>
  );
}
