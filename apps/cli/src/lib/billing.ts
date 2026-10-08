import { client } from "./client";
import { openBrowser } from "./auth";
import { debugLog } from "./debug-log";
import type { ToastApi } from "../components/toast";

// Client side of billing. The Polar token is server-only, so everything here
// goes through the server's /api/billing routes via the typed RPC client — the
// CLI never talks to Polar directly.

// Start a purchase: ask the server for a checkout, then open it in the browser
// (same helper the /login flow uses). Owns its own user feedback so the command
// stays a one-liner.
export async function startUpgrade(toast: ToastApi): Promise<void> {
  try {
    const res = await client.api.billing.checkout.$post({ json: {} });
    if (!res.ok) {
      toast.error(
        res.status === 401
          ? "Sign in first — run /login."
          : "Couldn't start checkout.",
      );
      return;
    }
    const { url } = await res.json();
    openBrowser(url);
    toast.info("Opening checkout in your browser…");
  } catch (error) {
    debugLog("upgrade failed", error);
    toast.error("Couldn't reach the server — is it running?");
  }
}

// Credits as the user sees them. Requests are billed by the tokens they use, so
// balances carry fractions (987.42); two places is a fiftieth of a cent, which
// is as fine as anyone needs to read it.
export function formatCredits(credits: number): string {
  return credits.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

// The server answers a credit-gated route with 402 and a JSON body of
// { error: "insufficient credits", required, balance }. The AI SDK's transport
// surfaces a failed response by throwing with the body as the message, so that
// JSON is what lands in `error.message` — parse it back out rather than showing
// the user a raw payload.
export function isOutOfCreditsError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  try {
    const parsed: unknown = JSON.parse(message);
    return (
      typeof parsed === "object" &&
      parsed !== null &&
      (parsed as { error?: unknown }).error === "insufficient credits"
    );
  } catch {
    // Not JSON (proxy error page, truncated body, …) — fall back to a substring
    // check so the friendly message still wins where we can recognise it.
    return message.includes("insufficient credits");
  }
}
