import { useNavigate } from "react-router";
import { AsciiArt } from "../components/ascii-art";
import { ServerStatus } from "../components/server-status";
import { ChatTextArea } from "../components/chat-text-area";
import { ScreenShell } from "../components/screen-shell";

export function Home() {
  const navigate = useNavigate();

  return (
    <ScreenShell>
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <AsciiArt />
      </box>
      <ServerStatus />
      <ChatTextArea
        onSubmit={(text) => navigate("/chat", { state: { input: text } })}
      />
    </ScreenShell>
  );
}
