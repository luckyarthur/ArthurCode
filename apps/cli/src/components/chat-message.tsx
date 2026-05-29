import { TextAttributes } from "@opentui/core";
import {
  getToolName,
  isReasoningUIPart,
  isTextUIPart,
  isToolUIPart,
  type UIMessage,
} from "ai";

export function ChatMessage({ message }: { message: UIMessage }) {
  return (
    <box flexDirection="column">
      <text fg={message.role === "user" ? "cyan" : "green"}>
        {message.role === "user" ? "you" : "assistant"}
      </text>
      {message.parts.map((part, i) => (
        <MessagePart key={i} part={part} />
      ))}
    </box>
  );
}

function MessagePart({ part }: { part: UIMessage["parts"][number] }) {
  if (isTextUIPart(part)) return <TextPart text={part.text} />;
  if (isReasoningUIPart(part)) return <ReasoningPart text={part.text} />;
  if (isToolUIPart(part)) {
    const name = getToolName(part);
    return part.state === "output-error" ? (
      <ToolErrorPart name={name} error={part.errorText} />
    ) : (
      <ToolPart name={name} state={part.state} />
    );
  }
  return null;
}

function TextPart({ text }: { text: string }) {
  return <text>{text}</text>;
}

function ReasoningPart({ text }: { text: string }) {
  return <text attributes={TextAttributes.DIM}>{text}</text>;
}

function ToolPart({ name, state }: { name: string; state: string }) {
  return (
    <text attributes={TextAttributes.DIM}>
      [{name}] {state}
    </text>
  );
}

function ToolErrorPart({ name, error }: { name: string; error: string }) {
  return (
    <text fg="red">
      [{name}] {error}
    </text>
  );
}
