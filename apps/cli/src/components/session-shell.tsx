import type { ReactNode } from "react";
import { TextAttributes } from "@opentui/core";
import { ScreenShell } from "./screen-shell";
import { ChatTextArea } from "./chat-text-area";
import { TokenUsage } from "./token-usage";
import { Spinner } from "./spinner";
import { useChatConfig } from "../lib/chat-config";
import { useRunCommand } from "../lib/commands";

// The chat frame both session screens render in — /sessions/new while the
// session is being created, /sessions/:id once it exists — so the hand-off
// between them is seamless: the same transcript area, input and footer, only
// the content changes.
//
//   transcript  a <scrollbox> that sticks to the bottom: new content lands at
//               the bottom and the view follows it as a reply streams in, unless
//               the user has scrolled up to read. Two props, no scroll maths.
//   input       the shared ChatTextArea, with the current model and mode.
//   footer      a spinner while `loading`, on the left; the Tab hint on the
//               right. The spinner's cell keeps its width when empty, so the
//               hint never jumps as loading flips.
interface SessionShellProps {
  children?: ReactNode;
  onSubmit: (text: string) => void;
  inputDisabled?: boolean;
  loading?: boolean;
  placeholder?: string;
}

export function SessionShell({
  children,
  onSubmit,
  inputDisabled = false,
  loading = false,
  placeholder = "Reply…",
}: SessionShellProps) {
  const { modelId, modeId, cycleMode } = useChatConfig();
  const runCommand = useRunCommand();
  return (
    <ScreenShell>
      <scrollbox flexGrow={1} stickyScroll stickyStart="bottom">
        <box flexDirection="column" gap={1}>
          {children}
        </box>
      </scrollbox>
      <TokenUsage />
      <ChatTextArea
        placeholder={placeholder}
        disabled={inputDisabled}
        modelId={modelId}
        modeId={modeId}
        onCycleMode={cycleMode}
        onSubmit={onSubmit}
        onCommand={runCommand}
      />
      <box flexDirection="row" justifyContent="space-between" height={1}>
        <box minWidth={8}>{loading ? <Spinner /> : null}</box>
        <text attributes={TextAttributes.DIM}>tab switch mode</text>
      </box>
    </ScreenShell>
  );
}
