import { useEffect } from "react";
import { useCompletion } from "@ai-sdk/react";
import { TextAttributes } from "@opentui/core";
import { client } from "../lib/client";

export function Llm() {
  const { completion, complete, isLoading, error, stop } = useCompletion({
    api: client.generate.$url().toString(),
    streamProtocol: "text",
  });

  useEffect(() => {
    void complete("Say hi in one short sentence.");
    return () => stop(); // abort in-flight request on unmount
  }, []);

  return (
    <box flexDirection="column" padding={1} gap={1}>
      <text attributes={TextAttributes.BOLD}>LLM Response</text>
      <text>{completion || "…"}</text>
      {error && <text fg="red">error: {error.message}</text>}
      {!isLoading && completion && <text fg="gray">— done —</text>}
    </box>
  );
}
