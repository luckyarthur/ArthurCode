import { useRef } from "react";
import { TextAttributes, type TextareaRenderable } from "@opentui/core";
import { useNavigate } from "react-router";

export function PromptArea() {
  const navigate = useNavigate();
  const ref = useRef<TextareaRenderable>(null);

  return (
    <box flexDirection="column" gap={1} width="100%">
      <box
        border
        borderStyle="rounded"
        flexDirection="row"
        paddingLeft={1}
        paddingRight={1}
        gap={1}
      >
        <text>{">"}</text>
        <textarea
          ref={ref}
          placeholder="Ask anything..."
          height={3}
          flexGrow={1}
          focused
          onSubmit={() =>
            navigate("/chat", {
              state: { input: ref.current?.plainText ?? "" },
            })
          }
          keyBindings={[
            { name: "return", action: "submit" },
            { name: "kpenter", action: "submit" },
            { name: "linefeed", action: "submit" },
            { name: "return", shift: true, action: "newline" },
            { name: "kpenter", shift: true, action: "newline" },
            { name: "linefeed", shift: true, action: "newline" },
          ]}
        />
      </box>
      <text attributes={TextAttributes.DIM}>
        enter to submit · shift+enter for newline · ctrl+c to exit
      </text>
    </box>
  );
}
