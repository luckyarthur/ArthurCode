import { useEffect, useState } from "react";
import { TextAttributes } from "@opentui/core";
import { client } from "../lib/client";

export function Llm() {
  const [text, setText] = useState("loading…");

  useEffect(() => {
    client.generate
      .$get()
      .then((res) => {
        if (!res.ok) throw new Error(`server returned ${res.status}`);
        return res.json();
      })
      .then((data) => setText(data.text))
      .catch((e: unknown) =>
        setText(`error: ${e instanceof Error ? e.message : String(e)}`),
      );
  }, []);

  return (
    <box flexDirection="column" padding={1} gap={1}>
      <text attributes={TextAttributes.BOLD}>LLM Response</text>
      <text>{text}</text>
    </box>
  );
}
