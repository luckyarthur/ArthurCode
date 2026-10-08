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
import { getModel } from "@arthurcode/ai/models";
import { getMode } from "@arthurcode/ai/modes";
import {
  readMessageMetadata,
  type MessageMetadata,
} from "@arthurcode/ai/metadata";
import { hasContent } from "@arthurcode/ai/history";
import { useTheme } from "../../lib/theme";
import { formatDuration } from "../../lib/format-duration";
import { ErrorMessage } from "./error-message";

type ToolPartUnion = ToolUIPart | DynamicToolUIPart;

// The footer under a reply: "◉ model · mode · 4.3s" once it has finished,
// "◉ model · mode · interrupted" (dimmed) if the user stopped it. The server
// stamps model and mode when the reply starts and the duration when it ends
// (messageMetadata in routes/sessions), and they're stored with the message, so
// a reopened session labels its replies the same way.
function footerParts(metadata: MessageMetadata): string[] {
  if (!metadata.modelId) return [];
  const parts = [getModel(metadata.modelId)?.label ?? metadata.modelId];
  const mode = metadata.modeId ? getMode(metadata.modeId) : undefined;
  if (mode) parts.push(mode.label.toLowerCase());
  if (metadata.interrupted) parts.push("interrupted");
  else if (metadata.durationMs !== undefined) {
    parts.push(formatDuration(metadata.durationMs));
  }
  return parts;
}

// An assistant turn: its parts in order (text, reasoning, tool calls), then the
// footer. While `streaming`, the footer waits — it describes a finished reply.
// A reply whose turn failed shows what it produced, then the failure. A reply
// with nothing to show yet (or ever — failed before a token) renders nothing.
export function BotMessage({
  message,
  streaming = false,
}: {
  message: UIMessage;
  streaming?: boolean;
}) {
  const theme = useTheme();
  const metadata = readMessageMetadata(message.metadata);
  const footer = streaming ? [] : footerParts(metadata);
  const visible = hasContent(message);
  if (!visible && !metadata.error && !streaming) return null;
  return (
    <box width="100%" flexDirection="column" gap={1}>
      <box width="100%" flexDirection="column" paddingX={3} paddingY={1} gap={1}>
        <box flexDirection="column">
          {message.parts.map((part, i) => (
            <MessagePart key={i} part={part} />
          ))}
        </box>
        {footer.length > 0 && (
          <box flexDirection="row" gap={2}>
            <text fg={metadata.interrupted ? theme.muted : theme.accent}>◉</text>
            <text
              attributes={metadata.interrupted ? TextAttributes.DIM : undefined}
            >
              {footer.join(" · ")}
            </text>
          </box>
        )}
      </box>
      {metadata.error && <ErrorMessage message={metadata.error} />}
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
