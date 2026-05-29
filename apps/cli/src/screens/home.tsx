import { useNavigate } from "react-router";
import { AsciiArt } from "../components/ascii-art";
import { ServerStatus } from "../components/server-status";
import { ChatTextArea } from "../components/chat-text-area";

export function Home() {
  const navigate = useNavigate();

  return (
    <box flexDirection="column" width="100%" height="100%" padding={1} gap={1}>
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <AsciiArt />
      </box>
      <ServerStatus />
      <ChatTextArea
        onSubmit={(text) => navigate("/chat", { state: { input: text } })}
      />
    </box>
  );
}
