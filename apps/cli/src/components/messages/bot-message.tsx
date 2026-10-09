import type { ReactNode } from "react";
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
import { SplitBorder } from "../border";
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

// An assistant turn: its parts in order — thinking, tool calls, text — then the
// footer. `live` while its turn is still going (streaming, or a tool running
// between requests): the footer waits, since it describes a finished reply, and
// a tool call still waiting on its result says so. A reply whose turn failed
// shows what it produced, then the failure. A reply with nothing to show yet
// (or ever — failed before a token) renders nothing.
export function BotMessage({
  message,
  live = false,
}: {
  message: UIMessage;
  live?: boolean;
}) {
  const theme = useTheme();
  const metadata = readMessageMetadata(message.metadata);
  const footer = live ? [] : footerParts(metadata);
  const visible = hasContent(message);
  if (!visible && !metadata.error && !live) return null;
  return (
    <box width="100%" flexDirection="column" gap={1}>
      <box width="100%" flexDirection="column" paddingX={3} paddingY={1} gap={1}>
        {groupParts(message.parts).map((group) => (
          <PartGroup key={group.key} group={group} live={live} />
        ))}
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

type Part = UIMessage["parts"][number];

type Group =
  | { kind: "text"; key: number; parts: TextUIPart[] }
  | { kind: "reasoning"; key: number; parts: ReasoningUIPart[] }
  | { kind: "tool"; key: number; parts: ToolPartUnion[] };

// Runs of the same kind of part, each drawn as one section: a model that thinks
// in three blocks reads as one block of thinking, and four reads in a row as
// one list of calls, rather than a stack of separately framed fragments. Parts
// with nothing to show — step boundaries, blank text, a provider's empty
// reasoning — are dropped and don't break a run. Keyed by the index of a run's
// first part, which stays put as the reply streams.
function groupParts(parts: Part[]): Group[] {
  const groups: Group[] = [];
  parts.forEach((part, index) => {
    const last = groups.at(-1);
    if (isTextUIPart(part)) {
      if (!part.text.trim()) return;
      if (last?.kind === "text") last.parts.push(part);
      else groups.push({ kind: "text", key: index, parts: [part] });
    } else if (isReasoningUIPart(part)) {
      if (!part.text.trim()) return;
      if (last?.kind === "reasoning") last.parts.push(part);
      else groups.push({ kind: "reasoning", key: index, parts: [part] });
    } else if (isToolUIPart(part)) {
      if (last?.kind === "tool") last.parts.push(part);
      else groups.push({ kind: "tool", key: index, parts: [part] });
    }
  });
  return groups;
}

function PartGroup({ group, live }: { group: Group; live: boolean }) {
  switch (group.kind) {
    case "text":
      return (
        <box flexDirection="column" gap={1}>
          {group.parts.map((part, i) => (
            <text key={i}>{part.text.trim()}</text>
          ))}
        </box>
      );
    case "reasoning":
      return (
        <Section gap={1}>
          {group.parts.map((part, i) => (
            <text key={i} attributes={TextAttributes.DIM | TextAttributes.ITALIC}>
              {part.text.trim()}
            </text>
          ))}
        </Section>
      );
    case "tool":
      return (
        <Section>
          {group.parts.map((part) => (
            <ToolCall key={part.toolCallId} part={part} live={live} />
          ))}
        </Section>
      );
  }
}

// Thinking and tool calls sit behind a muted rule down the left edge — the
// input's bar, quieter — so they read as the work behind the answer, set apart
// from the answer itself. Paragraphs of thinking are spaced; a run of tool
// calls is a tight list.
function Section({ children, gap = 0 }: { children: ReactNode; gap?: number }) {
  const theme = useTheme();
  return (
    <box
      border={["left"]}
      customBorderChars={SplitBorder.customBorderChars}
      borderColor={theme.muted}
      paddingLeft={2}
      flexDirection="column"
      gap={gap}
    >
      {children}
    </box>
  );
}

// The one argument worth showing beside a tool call: the command it ran, the
// pattern it searched for (and where, when not everywhere), or the file it
// touched — so a transcript (live or reopened from /sessions) says what each
// call did, not just that it happened. Tool input is untyped on the client, so
// it is read through a schema, not a cast; anything unrecognised just shows no
// summary.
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
  const where = path && path !== "." ? ` in ${path}` : "";
  const summary = (command ?? (pattern ? `${pattern}${where}` : path))?.split(
    "\n",
  )[0];
  if (!summary) return undefined;
  return summary.length > MAX_SUMMARY_CHARS
    ? `${summary.slice(0, MAX_SUMMARY_CHARS)}…`
    : summary;
}

// "read_file" → "Read file". Generic, so a new tool needs no entry here.
function toolLabel(part: ToolPartUnion): string {
  const name = getToolName(part).replaceAll("_", " ");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

// One call, one line: "Read file  src/index.ts". While its result is still
// coming it ends in "…"; a call that failed shows why, in the danger colour; a
// call in a finished reply that never got a result (the CLI quit mid-tool, or
// the turn was stopped) says so instead of looking like it's still running.
function ToolCall({ part, live }: { part: ToolPartUnion; live: boolean }) {
  const theme = useTheme();
  const summary = summarizeToolInput(part.input);
  const done = part.state === "output-available";
  const failed = part.state === "output-error";
  const status = done || failed ? "" : live ? " …" : " · no result";
  return (
    <box flexDirection="row" gap={2}>
      <text fg={failed ? theme.danger : undefined}>{toolLabel(part)}</text>
      <text
        flexShrink={1}
        fg={failed ? theme.danger : undefined}
        attributes={failed ? undefined : TextAttributes.DIM}
      >
        {(summary ?? "") + status}
        {failed ? `${summary ? " — " : ""}${part.errorText}` : ""}
      </text>
    </box>
  );
}
