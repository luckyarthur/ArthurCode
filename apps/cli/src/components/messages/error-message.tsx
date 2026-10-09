import { TextAttributes } from "@opentui/core";
import { SplitBorder } from "../border";
import { useTheme } from "../../lib/theme";

// A failure shown in the transcript (a turn that errored, a session that
// couldn't be created or can't carry on here): dimmed text behind a rule in the
// danger colour, so it sits in the conversation without shouting over it.
export function ErrorMessage({ message }: { message: string }) {
  const theme = useTheme();
  return (
    <box
      width="100%"
      border={["left"]}
      borderColor={theme.danger}
      customBorderChars={SplitBorder.customBorderChars}
      paddingX={2}
      paddingY={1}
    >
      <text attributes={TextAttributes.DIM}>{message}</text>
    </box>
  );
}
