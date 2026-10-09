import { useNavigate } from "react-router";
import { TextAttributes } from "@opentui/core";
import { AsciiArt } from "../components/ascii-art";
import { ServerStatus } from "../components/server-status";
import { TokenUsage } from "../components/token-usage";
import { ChatTextArea } from "../components/chat-text-area";
import { ScreenShell } from "../components/screen-shell";
import { useRunCommand } from "../lib/commands";
import { useChatConfig } from "../lib/chat-config";

export function Home() {
  const navigate = useNavigate();
  const runCommand = useRunCommand();
  // Home shows the same model footer as the chat screen, so /model can be used
  // before the first message and the choice carries into the session.
  const { modelId, modeId, cycleMode, snapshot } = useChatConfig();

  // Navigate at once — no waiting on the server here. /sessions/new shows the
  // message straight away and creates the session in the background (see
  // screens/new-session.tsx), so submitting never freezes the prompt.
  // The model and mode go along as they are now (see TurnConfig): the message
  // runs on what was showing when Enter was pressed.
  function startSession(text: string) {
    navigate("/sessions/new", { state: { message: text, turn: snapshot() } });
  }

  // The logo and the prompt are one centred group — the prompt sits right under
  // the wordmark, not pinned to the bottom of the screen. Width is capped so the
  // input stays a comfortable line length on a wide terminal; the status lines
  // stay at the bottom, out of the way.
  return (
    <ScreenShell>
      <box
        flexGrow={1}
        alignItems="center"
        justifyContent="center"
        gap={2}
      >
        <AsciiArt />
        <box width="100%" maxWidth={80} flexDirection="column" gap={1}>
          <ChatTextArea
            modelId={modelId}
            modeId={modeId}
            onCycleMode={cycleMode}
            onSubmit={startSession}
            onCommand={runCommand}
          />
          {/* The same hint the session screen's footer gives, so Tab is
              discoverable before the first message too. */}
          <box flexDirection="row" justifyContent="flex-end">
            <text attributes={TextAttributes.DIM}>tab switch mode</text>
          </box>
        </box>
      </box>
      <ServerStatus />
      <TokenUsage />
    </ScreenShell>
  );
}
