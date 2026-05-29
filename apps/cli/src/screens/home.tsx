import { useNavigate } from "react-router";
import { client } from "../lib/client";
import { AsciiArt } from "../components/ascii-art";
import { ServerStatus } from "../components/server-status";
import { TokenUsage } from "../components/token-usage";
import { ChatTextArea } from "../components/chat-text-area";
import { ScreenShell } from "../components/screen-shell";

export function Home() {
  const navigate = useNavigate();

  // Mint the session on the server first, then route to /sessions/:id carrying
  // the first prompt in navigation state. The server owns id generation, so the
  // Chat screen never has to invent or persist one — the id is in the URL from
  // the moment it mounts.
  async function startSession(text: string) {
    const res = await client.sessions.$post();
    if (!res.ok) return; // creation failed; stay on home rather than route to a dead session
    const { id } = await res.json();
    navigate(`/sessions/${id}`, { state: { input: text } });
  }

  return (
    <ScreenShell>
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <AsciiArt />
      </box>
      <ServerStatus />
      <TokenUsage />
      <ChatTextArea onSubmit={(text) => void startSession(text)} />
    </ScreenShell>
  );
}
