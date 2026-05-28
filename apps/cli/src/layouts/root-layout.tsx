import { Outlet } from "react-router";

export function RootLayout() {
  return (
    <box flexDirection="column" flexGrow={1}>
      <Outlet />
    </box>
  );
}
