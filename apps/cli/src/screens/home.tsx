import { useState } from "react";
import { useNavigate } from "react-router";
import { client } from "../lib/client";
import { AsciiArt } from "../components/ascii-art";
import { ServerStatus } from "../components/server-status";
import { TokenUsage } from "../components/token-usage";
import { ChatTextArea } from "../components/chat-text-area";
import { ScreenShell } from "../components/screen-shell";
import { useRunCommand } from "../lib/commands";
import { useChatConfig } from "../lib/chat-config";
import { useTheme } from "../lib/theme";

export function Home() {
  const navigate = useNavigate();
  const runCommand = useRunCommand();
  const theme = useTheme();
  // Home shows the same model footer as the chat screen, so /model can be used
  // before the first message and the choice carries into the session.
  const { modelId, modeId } = useChatConfig();
  const [error, setError] = useState<string | null>(null);

  // Mint the session on the server first, then route to /sessions/:id carrying
  // the first prompt in navigation state. The server owns id generation, so the
  // Chat screen never has to invent or persist one — the id is in the URL from
  // the moment it mounts.
  async function startSession(text: string) {
    setError(null);
    try {
      const res = await client.sessions.$post();
      if (!res.ok) {
        // Server reachable but refused (e.g. the DB is down): stay on Home.
        setError("Couldn't start a session — the server returned an error.");
        return;
      }
      const { id } = await res.json();
      navigate(`/sessions/${id}`, { state: { input: text } });
    } catch {
      // Network-level failure: when the server is down, fetch *rejects* rather
      // than returning a non-ok response. Catch it here so a transient outage
      // degrades to a visible message instead of an unhandled rejection that
      // tears the whole TUI down.
      setError("Couldn't reach the server — is it running?");
    }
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
          {error && <text fg={theme.danger}>{error}</text>}
          <ChatTextArea
            modelId={modelId}
            modeId={modeId}
            onSubmit={startSession}
            onCommand={runCommand}
          />
        </box>
      </box>
      <ServerStatus />
      <TokenUsage />
    </ScreenShell>
  );
}
