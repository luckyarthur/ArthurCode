import type { ReactNode } from "react";
import { Outlet } from "react-router";
import { DialogProvider, type DialogId } from "../components/dialog";
import { SessionsDialog } from "../components/sessions-dialog";
import { ThemeDialog } from "../components/theme-dialog";
import { ModelDialog } from "../components/model-dialog";
import { ModeDialog } from "../components/mode-dialog";
import { UsageDialog } from "../components/usage-dialog";
import { ChatConfigProvider } from "../lib/chat-config";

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

// ChatConfigProvider wraps DialogProvider so the dialogs it renders (ModelDialog)
// can read and write chat settings through useChatConfig, same as the screens.
export function RootLayout() {
  return (
    <ChatConfigProvider>
      <DialogProvider dialogs={DIALOGS}>
        <box flexDirection="column" flexGrow={1}>
          <Outlet />
        </box>
      </DialogProvider>
    </ChatConfigProvider>
  );
}
