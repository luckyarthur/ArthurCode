import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTerminalDimensions } from "@opentui/react";
import { useTheme, type Theme } from "../lib/theme";
import { SplitBorder } from "./border";

// A minimal toast system in three composable pieces, mirroring dialog.tsx:
//   - ToastProvider — state (the live stack) + the imperative API.
//   - ToastViewport — the absolute, upper-right container the stack renders in.
//   - Toast         — one auto-dismissing notification (no close button).
//
// The API is Sonner-shaped: a callable `toast(message)` with variant helpers
// hanging off it (`toast.success(...)`, `toast.error(...)`, `toast.info(...)`),
// plus `toast.dismiss(id?)`. `toast.show({ message, variant })` takes the same
// thing as one options object, for callers that pick the variant at runtime.
// Grab it once with `const toast = useToast()` and call it from anywhere under
// the provider — no JSX to render, no state to keep.
//
//   const toast = useToast();
//   toast.success("Saved");
//   toast.error("Something broke", { duration: 8000 });
//   toast.show({ message: "Starting new conversation", variant: "success" });
//   const id = toast("Working…"); toast.dismiss(id);

export type ToastVariant = "default" | "success" | "error" | "info";

export interface ToastOptions {
  // How long the toast stays up, in ms. Defaults to DEFAULT_DURATION.
  duration?: number;
}

// `toast.show`'s argument: the message and variant together. The variant
// defaults to "info".
export interface ToastShowOptions extends ToastOptions {
  message: string;
  variant?: ToastVariant;
}

// A live toast. `id` is monotonic — used as the React key and the dismiss handle.
interface ToastRecord {
  id: number;
  message: string;
  variant: ToastVariant;
}

// The callable API object. `toast(message)` shows a default toast; the variant
// methods are shorthands; every creator returns the new toast's id so a caller
// can dismiss it early. `dismiss()` with no id clears all.
export interface ToastApi {
  (message: string, options?: ToastOptions): number;
  success: (message: string, options?: ToastOptions) => number;
  error: (message: string, options?: ToastOptions) => number;
  info: (message: string, options?: ToastOptions) => number;
  show: (options: ToastShowOptions) => number;
  dismiss: (id?: number) => void;
}

export const DEFAULT_DURATION = 3000;

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a <ToastProvider>");
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  // Non-render state: the next id, and the auto-dismiss timer per toast (so we
  // can cancel one on manual dismiss and all of them on unmount).
  const nextId = useRef(0);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const remove = useCallback((id: number) => {
    const timer = timers.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timers.current.delete(id);
    }
    setToasts((list) => list.filter((toast) => toast.id !== id));
  }, []);

  const add = useCallback(
    (message: string, variant: ToastVariant, options?: ToastOptions) => {
      const id = ++nextId.current;
      setToasts((list) => [...list, { id, message, variant }]);
      // Auto-close: no button, just a timer that removes it (which also clears
      // this timer). setTimeout, not an async sleep, so there's no floating
      // promise — matches the repo's no-fire-and-forget rule. unref() so a toast
      // still on screen never holds the process open on the way out.
      timers.current.set(
        id,
        setTimeout(
          () => remove(id),
          options?.duration ?? DEFAULT_DURATION,
        ).unref(),
      );
      return id;
    },
    [remove],
  );

  const dismiss = useCallback(
    (id?: number) => {
      if (id !== undefined) {
        remove(id);
        return;
      }
      for (const timer of timers.current.values()) clearTimeout(timer);
      timers.current.clear();
      setToasts([]);
    },
    [remove],
  );

  // Cancel every pending timer if the provider unmounts.
  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending.values()) clearTimeout(timer);
      pending.clear();
    };
  }, []);

  // The stable callable API: a function with the variant helpers and dismiss
  // attached. Stable across renders (add/dismiss are stable), so consumers can
  // hold onto it or list it in effect deps without churn.
  const api = useMemo<ToastApi>(() => {
    const toast = ((message: string, options?: ToastOptions) =>
      add(message, "default", options)) as ToastApi;
    toast.success = (message, options) => add(message, "success", options);
    toast.error = (message, options) => add(message, "error", options);
    toast.info = (message, options) => add(message, "info", options);
    toast.show = ({ message, variant = "info", ...options }) =>
      add(message, variant, options);
    toast.dismiss = dismiss;
    return toast;
  }, [add, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <ToastViewport toasts={toasts} />
    </ToastContext.Provider>
  );
}

// Upper-right container, drawn above everything else (zIndex over the dialog's
// 100). It's not a full-screen backdrop and registers no keyboard layer —
// toasts are non-interactive and never modal, so input flows straight past.
// Newest on top; renders nothing when the stack is empty.
export function ToastViewport({ toasts }: { toasts: ToastRecord[] }) {
  // Cap the width the way opencode does — clamp to 60, leaving a margin — so a
  // long message wraps instead of running to the edge. The hook must run before
  // the early return.
  const { width } = useTerminalDimensions();
  if (toasts.length === 0) return null;
  const maxWidth = Math.min(60, width - 6);
  return (
    <box
      position="absolute"
      top={2}
      right={2}
      zIndex={200}
      flexDirection="column"
      alignItems="flex-end"
      gap={1}
    >
      {[...toasts].reverse().map((toast) => (
        <Toast key={toast.id} toast={toast} maxWidth={maxWidth} />
      ))}
    </box>
  );
}

// One notification, styled after opencode's TUI toast: no boxed frame — just a
// heavy vertical rule (┃) down both edges, tinted by variant, over a
// panel-coloured background, with the message word-wrapped in the default text
// colour. No glyph, no close button; it leaves on its timer.
function Toast({ toast, maxWidth }: { toast: ToastRecord; maxWidth: number }) {
  const theme = useTheme();
  // The message gets an explicit width — its widest line, capped at what fits
  // inside the frame — and the frame sizes itself around it. Neither layout
  // alternative wraps: `width="100%"` resolves against the viewport column,
  // which has no width of its own, so the text keeps its one-line width and
  // runs past the right rule; and left to shrink-to-fit, OpenTUI 0.2.15
  // measures text sized "at most N wide" as one row tall, so it wraps but every
  // line after the first is clipped. A fixed width is measured exactly: the
  // text wraps there and reports all its lines.
  const textWidth = Math.max(
    1,
    Math.min(maxWidth - FRAME_WIDTH, widestLine(toast.message)),
  );
  return (
    <box
      backgroundColor={theme.surface}
      borderColor={accentFor(theme, toast.variant)}
      border={SplitBorder.border}
      customBorderChars={SplitBorder.customBorderChars}
      justifyContent="center"
      alignItems="flex-start"
      paddingLeft={2}
      paddingRight={2}
      paddingTop={1}
      paddingBottom={1}
    >
      <text wrapMode="word" width={textWidth}>
        {toast.message}
      </text>
    </box>
  );
}

// Columns the frame takes around the message: a ┃ rule and two columns of
// padding on each side.
const FRAME_WIDTH = 6;

// The message's widest line in terminal columns (wide characters count two).
function widestLine(message: string): number {
  return Math.max(...message.split("\n").map((line) => Bun.stringWidth(line)));
}

// Variant → theme colour, by role. "default"/"info" share the accent; success
// and error map to their semantic tokens.
function accentFor(theme: Theme, variant: ToastVariant): string {
  switch (variant) {
    case "success":
      return theme.success;
    case "error":
      return theme.danger;
    default:
      return theme.accent;
  }
}
