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
import { useTheme } from "../lib/theme";

// A minimal modal dialog system in three composable pieces:
//   - DialogProvider — owns *which* dialog is open, by identity.
//   - DialogOverlay  — the full-screen dimmed backdrop; registers a keyboard
//                      layer while open so Escape / Ctrl+C close the dialog.
//   - Dialog         — a titled panel with an "escape" button.
//
// The API is state-wise, not component-wise: a caller opens a dialog by *id*
// (`open("sessions")`), never by handing over a component to render. The
// provider holds a single `active` id and renders the one matching entry from
// the `dialogs` registry it's given, so at most one dialog can ever be open —
// opening one always replaces whatever was showing. The registry is wired at
// the composition root (root-layout), which keeps this module free of any
// concrete dialog and gives `open` an exhaustively-typed set of ids.

// The set of dialogs the app can open. Adding one is a two-line change: extend
// this union, then add its entry to the registry in root-layout (TypeScript
// forces the second half — the registry is a Record over this union).
export type DialogId = "sessions" | "theme" | "model" | "mode" | "usage";

export interface DialogContextValue {
  // The open dialog's id, or null when none is open. Reactive.
  active: DialogId | null;
  // Show a dialog by id, replacing any currently open one.
  open: (id: DialogId) => void;
  close: () => void;
}

const DialogContext = createContext<DialogContextValue | null>(null);

export function useDialog(): DialogContextValue {
  const ctx = useContext(DialogContext);
  if (!ctx) throw new Error("useDialog must be used within a <DialogProvider>");
  return ctx;
}

export function DialogProvider({
  dialogs,
  children,
}: {
  // id → the element to render for it. One entry per DialogId (enforced by the
  // Record type). Supplied by the composition root so this module stays generic.
  dialogs: Record<DialogId, ReactNode>;
  children: ReactNode;
}) {
  const [active, setActive] = useState<DialogId | null>(null);

  const open = useCallback((id: DialogId) => setActive(id), []);
  const close = useCallback(() => setActive(null), []);
  const value = useMemo(
    () => ({ active, open, close }),
    [active, open, close],
  );

  return (
    <DialogContext.Provider value={value}>
      {children}
      {active && <DialogOverlay>{dialogs[active]}</DialogOverlay>}
    </DialogContext.Provider>
  );
}

// Full-screen backdrop: covers the whole terminal (absolute, inset to every
// edge), dims what's behind it, and centres the dialog. Sits above app content
// via zIndex; clicks on the backdrop are absorbed (the overlay is the top hit
// target), keeping the dialog modal.
// The keyboard layer an open dialog occupies. Exported so a dialog's own key
// handling can check it's on top, rather than each one repeating the string.
export const DIALOG_LAYER = "dialog";

export function DialogOverlay({ children }: { children: ReactNode }) {
  const { close } = useDialog();
  const theme = useTheme();
  // Topmost layer while mounted (i.e. while a dialog is open): claim Escape and
  // Ctrl+C to close. On unmount it unregisters and routing falls back to the
  // layer below — usually the chat text area.
  useLayer(DIALOG_LAYER, (key) => {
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
      backgroundColor={theme.scrim}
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
  const theme = useTheme();
  return (
    <box
      border
      borderStyle="rounded"
      backgroundColor={theme.surface}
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
