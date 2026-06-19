import { Outlet } from "react-router";
import { DialogProvider } from "../components/dialog";

export function RootLayout() {
  return (
    <DialogProvider>
      <box flexDirection="column" flexGrow={1}>
        <Outlet />
      </box>
    </DialogProvider>
  );
}
