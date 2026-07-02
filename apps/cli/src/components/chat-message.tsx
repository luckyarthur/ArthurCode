import { TextAttributes } from "@opentui/core";
import {
  getToolName,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  type DynamicToolUIPart,
  type ReasoningUIPart,
  type TextUIPart,
  type ToolUIPart,
  type UIMessage,
} from "ai";
import { useTheme } from "../lib/theme";

type ToolPartUnion = ToolUIPart | DynamicToolUIPart;

export function ChatMessage({ message }: { message: UIMessage }) {
  const theme = useTheme();
  return (
    <box flexDirection="column">
      <text fg={message.role === "user" ? theme.accent : theme.success}>
        {message.role === "user" ? "you" : "assistant"}
      </text>
      {message.parts.map((part, i) => (
        <MessagePart key={i} part={part} />
      ))}
    </box>
  );
}

function MessagePart({ part }: { part: UIMessage["parts"][number] }) {
  if (isTextUIPart(part)) return <TextPart part={part} />;
  if (isReasoningUIPart(part)) return <ReasoningPart part={part} />;
  if (isToolUIPart(part)) {
    return part.state === "output-error" ? (
      <ToolErrorPart part={part} />
    ) : (
      <ToolPart part={part} />
    );
  }
  return null;
}

function TextPart({ part }: { part: TextUIPart }) {
  return <text>{part.text}</text>;
}

function ReasoningPart({ part }: { part: ReasoningUIPart }) {
  return <text attributes={TextAttributes.DIM}>{part.text}</text>;
}

function ToolPart({ part }: { part: ToolPartUnion }) {
  return (
    <text attributes={TextAttributes.DIM}>
      [{getToolName(part)}] {part.state}
    </text>
  );
}

function ToolErrorPart({
  part,
}: {
  part: Extract<ToolPartUnion, { state: "output-error" }>;
}) {
  const theme = useTheme();
  return (
    <text fg={theme.danger}>
      [{getToolName(part)}] {part.errorText}
    </text>
  );
}
