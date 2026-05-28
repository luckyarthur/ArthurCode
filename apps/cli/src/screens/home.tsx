import { AsciiArt } from "../components/ascii-art";
import { PromptArea } from "../components/prompt-area";
import { ServerStatus } from "../components/server-status";

export function Home() {
  return (
    <box flexDirection="column" width="100%" height="100%" padding={1} gap={1}>
      <box flexGrow={1} alignItems="center" justifyContent="center">
        <AsciiArt />
      </box>
      <ServerStatus />
      <PromptArea />
    </box>
  );
}
