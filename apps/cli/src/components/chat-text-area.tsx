import { useRef } from "react";
import { TextAttributes, type TextareaRenderable } from "@opentui/core";
import { Border } from "./border";
import { Popover } from "./popover";
import { useCommandPopover } from "../lib/use-command-popover";
import type { Command } from "../lib/commands";

interface ChatTextAreaProps {
  onSubmit: (text: string) => void;
  // Invoked when a command is chosen (typed exactly, or picked from the popover).
  // The text area only routes; the parent (via useRunCommand) actually runs it.
  onCommand?: (command: Command) => void;
  placeholder?: string;
  disabled?: boolean;
}

export function ChatTextArea({
  onSubmit,
  onCommand,
  placeholder = "Ask anything…",
  disabled,
}: ChatTextAreaProps) {
  const ref = useRef<TextareaRenderable>(null);
  const popover = useCommandPopover({
    textareaRef: ref,
    onSubmit,
    onCommand,
    disabled,
  });

  return (
    <box flexDirection="column" gap={1}>
      {popover.open && (
        <Popover
          items={popover.matches.map((command) => ({
            title: `/${command.name}`,
            description: command.description,
          }))}
          selectedIndex={popover.selectedIndex}
          onHover={popover.onHover}
          onSelect={popover.onSelect}
        />
      )}
      <Border>
        <box flexDirection="row" gap={1}>
          <text>{">"}</text>
          <textarea
            ref={ref}
            placeholder={placeholder}
            height={3}
            flexGrow={1}
            focused
            onSubmit={popover.submit}
            onContentChange={popover.onContentChange}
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
      </Border>
      <text attributes={TextAttributes.DIM}>
        {popover.open
          ? "↑↓ to choose · enter to run · esc to dismiss"
          : "enter to submit · shift+enter for newline · ctrl+c to exit"}
      </text>
    </box>
  );
}
