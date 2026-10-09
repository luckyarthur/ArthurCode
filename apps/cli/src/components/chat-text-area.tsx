import { useRef } from "react";
import { TextAttributes, type TextareaRenderable } from "@opentui/core";
import { useKeyboard } from "@opentui/react";
import { Border } from "./border";
import { Popover } from "./popover";
import { useCommandPopover } from "../lib/use-command-popover";
import { useFileMentionPopover } from "../lib/use-file-mention-popover";
import { useLayer, useLayers } from "../lib/layers";
import { modeAccent, useTheme } from "../lib/theme";
import { getModel, getCodingAgentProviderLabel } from "@arthurcode/ai/models";
import { getMode } from "@arthurcode/ai/modes";
import type { Command } from "../lib/commands";

const LAYER_ID = "chatTextArea";

interface ChatTextAreaProps {
  onSubmit: (text: string) => void;
  // Invoked when a command is chosen (typed exactly, or picked from the popover).
  // The text area only routes; the parent (via useRunCommand) actually runs it.
  onCommand?: (command: Command) => void;
  // The model a turn will run on, shown in the footer. Passed in (read from
  // useChatConfig by the screen) rather than read here, keeping this component a
  // presentational input.
  modelId?: string;
  // The active mode, shown in the footer. It decides which tools the agent has,
  // so it belongs on screen — "plan" looks like a broken build otherwise.
  modeId?: string;
  // Called on Tab, to switch to the next mode. Omit it and Tab does nothing.
  onCycleMode?: () => void;
  // Called on Escape while a turn is running, to stop it. Present only when
  // there's something to interrupt; an open popover still takes Escape first.
  onInterrupt?: () => void;
  placeholder?: string;
  disabled?: boolean;
}

export function ChatTextArea({
  onSubmit,
  onCommand,
  modelId,
  modeId,
  onCycleMode,
  onInterrupt,
  placeholder = "Ask anything…",
  disabled,
}: ChatTextAreaProps) {
  const theme = useTheme();
  const ref = useRef<TextareaRenderable>(null);

  // Only the topmost layer owns the keyboard and shows its focus ring; when a
  // dialog opens it goes on top and this reads false — the textarea unfocuses
  // and both popovers stop handling keys, so nothing here acts behind it.
  const { getTopLayer } = useLayers();
  const isTop = getTopLayer() === LAYER_ID;

  const popover = useCommandPopover({
    textareaRef: ref,
    onSubmit,
    onCommand,
    disabled,
    active: isTop,
  });
  const fileMention = useFileMentionPopover({
    textareaRef: ref,
    disabled,
    active: isTop,
  });

  // Both popovers watch the same buffer; they're mutually exclusive (a leading
  // "/" command vs an "@" mention), so at most one is open at a time.
  const onContentChange = () => {
    popover.onContentChange();
    fileMention.sync();
  };

  // "Claude Haiku 4.5 · Anthropic" — both halves come from the shared registry,
  // so no provider or model name is spelled out here. An unregistered id renders
  // nothing rather than a broken label.
  const model = modelId ? getModel(modelId) : undefined;
  const providerLabel = modelId
    ? getCodingAgentProviderLabel(modelId)
    : undefined;
  const modeLabel = modeId ? getMode(modeId)?.label : undefined;
  const modelLabel = model
    ? providerLabel
      ? `${model.label} · ${providerLabel}`
      : model.label
    : undefined;
  // The input's rule and the mode label are painted in the mode's colour, so a
  // switch to plan mode (read-only) shows on the input itself, not just in text.
  const accent = modeAccent(theme, modeId);

  // Tab switches mode — while this input owns the keyboard and no popover is
  // open (Tab means nothing to a popover, but it shouldn't act from behind one).
  // preventDefault keeps the textarea from inserting a tab character.
  useKeyboard((key) => {
    if (!onCycleMode || !isTop || key.name !== "tab") return;
    if (key.shift || key.ctrl || key.meta) return;
    if (popover.visible || fileMention.open) return;
    key.preventDefault();
    onCycleMode();
  });

  // The text area is a keyboard layer. Ctrl+C / Escape route through it: a
  // visible popover (even an empty one) closes first; otherwise Ctrl+C clears non-empty input, or — when the
  // input is already empty — declines the key (returns false) so the layer
  // provider's default fires and quits the app. No special-casing the route.
  useLayer(LAYER_ID, (key) => {
    const ctrlC = key.ctrl && key.name === "c";
    if (!ctrlC && key.name !== "escape") return false;
    if (popover.visible) {
      popover.dismiss();
      return true;
    }
    if (fileMention.open) {
      fileMention.dismiss();
      return true;
    }
    if (ctrlC) {
      if ((ref.current?.plainText ?? "").length > 0) {
        ref.current?.clear();
        return true;
      }
      return false; // empty input → let the provider quit
    }
    if (onInterrupt) {
      onInterrupt(); // escape with a reply streaming → stop it
      return true;
    }
    return false; // escape with nothing to close
  });

  return (
    <box flexDirection="column" gap={1}>
      {/* The popovers float: absolutely positioned with their bottom edge on the
          input's top (bottom="100%"), drawn over whatever is above — the logo
          on Home, the transcript in a chat — instead of pushing it out of the
          way. zIndex keeps them under dialogs (100) and toasts (200). */}
      <box>
        {(popover.visible || fileMention.open) && (
          <box position="absolute" bottom="100%" width="100%" zIndex={50}>
            {popover.visible ? (
              <Popover
                items={popover.matches.map((command) => ({
                  title: `/${command.name}`,
                  description: command.description,
                }))}
                selectedIndex={popover.selectedIndex}
                onHover={popover.onHover}
                onSelect={popover.onSelect}
                emptyText="no matching commands"
              />
            ) : (
              <Popover
                items={fileMention.items.map((candidate) => ({
                  title: candidate.path,
                }))}
                selectedIndex={fileMention.selectedIndex}
                onHover={fileMention.onHover}
                onSelect={fileMention.onSelect}
              />
            )}
          </box>
        )}
        <Border color={accent}>
          <box flexDirection="row" gap={1}>
            <text>{">"}</text>
            <textarea
              ref={ref}
              placeholder={placeholder}
              height={3}
              flexGrow={1}
              focused={isTop}
              onSubmit={popover.submit}
              onContentChange={onContentChange}
              onCursorChange={fileMention.sync}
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
      </box>
      {/* Under the input: the status line ("build › Claude Haiku 4.5 ·
          Anthropic") on the left, the key hint on the right. The status line
          never shrinks — squeezed, it loses its spacing — so the hint is what
          gives way, and the hints are kept short enough that both fit on one
          line at Home's 80-column width. */}
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <box flexDirection="row" flexShrink={0}>
          {modeLabel && (
            <text fg={accent} attributes={TextAttributes.BOLD}>
              {modeLabel.toLowerCase()}
            </text>
          )}
          {modeLabel && modelLabel && (
            // Spacing comes from layout, not literal spaces — OpenTUI collapses
            // leading whitespace inside a text node.
            <box paddingX={1}>
              <text attributes={TextAttributes.DIM}>›</text>
            </box>
          )}
          {modelLabel && (
            <text attributes={TextAttributes.DIM}>{modelLabel}</text>
          )}
        </box>
        <text attributes={TextAttributes.DIM}>
          {popover.open
            ? "↑↓ choose · enter run · esc dismiss"
            : popover.visible
              ? "enter sends as a message · esc dismiss"
              : fileMention.open
                ? "↑↓ choose · enter insert · esc dismiss"
                : "shift+enter newline · ctrl+c exit"}
        </text>
      </box>
    </box>
  );
}
