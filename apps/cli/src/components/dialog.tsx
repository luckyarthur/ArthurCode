import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { TextAttributes } from "@opentui/core";
import { useLayer } from "../lib/layers";

// A minimal modal dialog system in three composable pieces:
//   - DialogProvider — state (which dialog is currently open).
//   - DialogOverlay  — the full-screen dimmed backdrop; registers a keyboard
//                      layer while open so Escape / Ctrl+C close the dialog.
//   - Dialog         — a titled panel with an "escape" button.
// Open one from anywhere under the provider with useDialog().open(<Dialog .../>).

export interface DialogContextValue {
  open: (content: ReactNode) => void;
  close: () => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export function useDialog(): DialogContextValue {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error("useDialog must be used within a <DialogProvider>");
  return ctx;
}

export function DialogProvider({ children }: { children: ReactNode }) {
  const [content, setContent] = useState<ReactNode | null>(null);

  const open = useCallback((node: ReactNode) => setContent(node), []);
  const close = useCallback(() => setContent(null), []);
  const value = useMemo(() => ({ open, close }), [open, close]);

  return (
    <DialogContext.Provider value={value}>
      {children}
      {content && <DialogOverlay>{content}</DialogOverlay>}
    </DialogContext.Provider>
  );
}

// Full-screen backdrop: covers the whole terminal (absolute, inset to every
// edge), dims what's behind it, and centres the dialog. Sits above app content
// via zIndex; clicks on the backdrop are absorbed (the overlay is the top hit
// target), keeping the dialog modal.
export function DialogOverlay({ children }: { children: ReactNode }) {
  const { close } = useDialog();
  // Topmost layer while mounted (i.e. while a dialog is open): claim Escape and
  // Ctrl+C to close. On unmount it unregisters and routing falls back to the
  // layer below — usually the chat text area.
  useLayer("dialog", (key) => {
    if (key.name === "escape" || (key.ctrl && key.name === "c")) {
      close();
      return true;
    }
    return false;
  });
  return (
    <box
      position="absolute"
      top={0}
      left={0}
      right={0}
      bottom={0}
      zIndex={100}
      alignItems="center"
      justifyContent="center"
      backgroundColor="rgba(0,0,0,0.6)"
    >
      {children}
    </box>
  );
}

interface DialogProps {
  title: string;
  // Text on the close button (top-right). Defaults to "esc"; clicking it or
  // pressing Escape closes the dialog.
  escapeLabel?: string;
  children?: ReactNode;
}

export function Dialog({ title, escapeLabel = "esc", children }: DialogProps) {
  const { close } = useDialog();
  return (
    <box
      border
      borderStyle="rounded"
      backgroundColor="#1e1e2e"
      flexDirection="column"
      gap={1}
      paddingX={2}
      paddingY={1}
      minWidth={40}
      maxWidth={80}
    >
      <box flexDirection="row" justifyContent="space-between" gap={2}>
        <text attributes={TextAttributes.BOLD}>{title}</text>
        <box
          paddingX={1}
          onMouseDown={(event) => {
            event.preventDefault(); // don't steal focus, just close
            close();
          }}
        >
          <text attributes={TextAttributes.DIM}>{escapeLabel}</text>
        </box>
      </box>
      {children}
    </box>
  );
}
