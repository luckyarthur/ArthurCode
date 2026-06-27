import { useRef } from "react";
import { TextAttributes, type TextareaRenderable } from "@opentui/core";
import { Border } from "./border";
import { Popover } from "./popover";
import { useCommandPopover } from "../lib/use-command-popover";
import { useLayer, useLayers } from "../lib/layers";
import type { Command } from "../lib/commands";

const LAYER_ID = "chatTextArea";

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

  // Only the topmost layer owns the keyboard and shows its focus ring; when a
  // dialog opens it goes on top and this reads false, hiding the cursor/ring.
  const { getTopLayer } = useLayers();
  const isTop = getTopLayer() === LAYER_ID;

  // The text area is a keyboard layer. Ctrl+C / Escape route through it: an open
  // popover closes first; otherwise Ctrl+C clears non-empty input, or — when the
  // input is already empty — declines the key (returns false) so the layer
  // provider's default fires and quits the app. No special-casing the route.
  useLayer(LAYER_ID, (key) => {
    const ctrlC = key.ctrl && key.name === "c";
    if (!ctrlC && key.name !== "escape") return false;
    if (popover.open) {
      popover.dismiss();
      return true;
    }
    if (ctrlC) {
      if ((ref.current?.plainText ?? "").length > 0) {
        ref.current?.clear();
        return true;
      }
      return false; // empty input → let the provider quit
    }
    return false; // escape with nothing to close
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
            focused={isTop}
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
