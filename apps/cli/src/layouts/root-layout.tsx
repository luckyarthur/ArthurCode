import type { ReactNode } from "react";
import { Outlet } from "react-router";
import { DialogProvider, type DialogId } from "../components/dialog";
import { SessionsDialog } from "../components/sessions-dialog";
import { ThemeDialog } from "../components/theme-dialog";
import { ModelDialog } from "../components/model-dialog";
import { ModeDialog } from "../components/mode-dialog";
import { UsageDialog } from "../components/usage-dialog";
import { ChatConfigProvider } from "../lib/chat-config";
import { ThemeProvider } from "../lib/theme";
import { LayerProvider } from "../lib/layers";
import { ToastProvider } from "../components/toast";
import { ThemedRoot } from "./themed-root";

// The dialog registry: each DialogId maps to the element rendered when that
// dialog is open. This is the one place that knows both the id and the concrete
// component, so the modal system (dialog.tsx) and the commands that open dialogs
// (commands.tsx) both stay decoupled from each other. Built once at module scope
// — the elements carry no props, so there's nothing to recompute per render.
const DIALOGS: Record<DialogId, ReactNode> = {
  sessions: <SessionsDialog />,
  theme: <ThemeDialog />,
  model: <ModelDialog />,
  mode: <ModeDialog />,
  usage: <UsageDialog />,
};

// Every provider, composed once around the routed screens. The layout route
// never unmounts, so theme, toasts, keyboard layers, chat settings and dialogs
// all persist across navigation. Order matters: each provider may use the ones
// outside it — dialogs register keyboard layers and read chat settings (and
// render inside the router, so they can navigate) — and ThemedRoot reads the
// theme, so it sits inside ThemeProvider.
export function RootLayout() {
  return (
    <ThemeProvider>
      <ToastProvider>
        <LayerProvider>
          <ChatConfigProvider>
            <DialogProvider dialogs={DIALOGS}>
              <ThemedRoot>
                <Outlet />
              </ThemedRoot>
            </DialogProvider>
          </ChatConfigProvider>
        </LayerProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
