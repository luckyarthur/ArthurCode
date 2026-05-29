import { useRef } from "react";
import { TextAttributes, type TextareaRenderable } from "@opentui/core";

interface ChatTextAreaProps {
  onSubmit: (text: string) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function ChatTextArea({
  onSubmit,
  placeholder = "Ask anything…",
  disabled,
}: ChatTextAreaProps) {
  const ref = useRef<TextareaRenderable>(null);

  const submit = () => {
    if (disabled) return;
    const text = ref.current?.plainText.trim();
    if (!text) return;
    onSubmit(text);
    ref.current?.clear();
  };

  return (
    <box flexDirection="column" gap={1} width="100%">
      <box border flexDirection="row" paddingX={1} gap={1}>
        <text>{">"}</text>
        <textarea
          ref={ref}
          placeholder={placeholder}
          height={3}
          flexGrow={1}
          focused
          onSubmit={submit}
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
