import { TextAttributes } from "@opentui/core";

export function PromptArea() {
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
          placeholder="Ask anything..."
          height={3}
          flexGrow={1}
          focused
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
