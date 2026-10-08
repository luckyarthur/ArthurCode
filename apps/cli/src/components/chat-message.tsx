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
import { z } from "zod";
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

// The one argument worth showing beside a tool call: the command it ran, the
// pattern it searched for, or the file it touched — so a transcript (live or
// reopened from /sessions) says what each call did, not just that it happened.
// Tool input is untyped on the client, so it is read through a schema, not a
// cast; anything unrecognised just shows no summary.
const toolInputSchema = z.object({
  command: z.string().optional(),
  pattern: z.string().optional(),
  path: z.string().optional(),
});

const MAX_SUMMARY_CHARS = 100;

function summarizeToolInput(input: unknown): string | undefined {
  const parsed = toolInputSchema.safeParse(input);
  if (!parsed.success) return undefined;
  const { command, pattern, path } = parsed.data;
  const summary = (command ?? pattern ?? path)?.split("\n")[0];
  if (!summary) return undefined;
  return summary.length > MAX_SUMMARY_CHARS
    ? `${summary.slice(0, MAX_SUMMARY_CHARS)}…`
    : summary;
}

function ToolPart({ part }: { part: ToolPartUnion }) {
  const summary = summarizeToolInput(part.input);
  return (
    <text attributes={TextAttributes.DIM}>
      [{getToolName(part)}] {summary ? `${summary} · ` : ""}
      {part.state}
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
