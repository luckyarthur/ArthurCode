// Must stay first: populates process.env from the CLI package's own .env before
// any module below reads configuration at load time (see lib/load-env.ts).
import "./lib/load-env";
import { createCliRenderer } from "@opentui/core";
import { createRoot } from "@opentui/react";
import { RouterProvider } from "react-router";
import { router } from "./router";
import { LayerProvider } from "./lib/layers";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./components/toast";

// exitOnCtrlC: false — the LayerProvider owns Ctrl+C routing (clear input / close
// the top layer / quit only when nothing claims it). If OpenTUI kept its default
// it would tear down the renderer before our provider ever saw the key.
// targetFps: 60 — smoother scrolling and typing than OpenTUI's default rate.
const renderer = await createCliRenderer({ exitOnCtrlC: false, targetFps: 60 });
createRoot(renderer).render(
  <ThemeProvider>
    <ToastProvider>
      <LayerProvider>
        <RouterProvider router={router} />
      </LayerProvider>
    </ToastProvider>
  </ThemeProvider>,
);

// OpenTUI puts the terminal into raw mode with mouse tracking enabled. It
// restores that on Ctrl-C and on its exit signals (SIGINT/SIGTERM/…) by calling
// renderer.destroy(), but its uncaughtException/unhandledRejection handler only
// *logs* — it never tears the renderer down. So a stray crash (e.g. a rejected
// server call while the backend is down) would leave the terminal in raw mode
// with mouse reporting still on, spewing escape codes like `35;43;22M` at the
// shell. Restore the terminal on those crash paths before exiting.
//
// Calling process.exit after renderer.destroy() is the OpenTUI-sanctioned exit
// for a fatal error (see the OpenTUI skill's core/gotchas.md): destroy() first
// returns the terminal to a clean state, so this isn't a bare process.exit. We
// must exit explicitly because our background pollers keep the event loop alive,
// so destroy() alone would leave a half-dead process behind.
function restoreTerminalAndExit(error: unknown): never {
  if (!renderer.isDestroyed) renderer.destroy();
  console.error(error);
  process.exit(1);
}

process.on("uncaughtException", (error) => {
  restoreTerminalAndExit(error);
});
process.on("unhandledRejection", (reason) => {
  restoreTerminalAndExit(reason);
});
