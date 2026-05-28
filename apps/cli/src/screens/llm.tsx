import { useEffect, useState } from "react";
import { TextAttributes } from "@opentui/core";
import { client } from "../lib/client";

export function Llm() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<"streaming" | "done" | "error">(
    "streaming",
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ac = new AbortController();

    (async () => {
      try {
        const res = await client.generate.$get(undefined, {
          init: { signal: ac.signal },
        });
        if (!res.ok) throw new Error(`server returned ${res.status}`);
        if (!res.body) throw new Error("no response body");

        const reader = res.body
          .pipeThrough(new TextDecoderStream())
          .getReader();

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value) setText((prev) => prev + value);
        }
        setStatus("done");
      } catch (e: unknown) {
        if ((e as { name?: string }).name === "AbortError") return;
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
      }
    })();

    return () => ac.abort();
  }, []);

  return (
    <box flexDirection="column" padding={1} gap={1}>
      <text attributes={TextAttributes.BOLD}>LLM Response</text>
      <text>{text || (status === "streaming" ? "…" : "")}</text>
      {status === "error" && <text fg="red">error: {error}</text>}
      {status === "done" && <text fg="gray">— done —</text>}
    </box>
  );
}
