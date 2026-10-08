import { useEffect, useState } from "react";
import { TextAttributes } from "@opentui/core";
import { Dialog } from "./dialog";
import { client } from "../lib/client";
import { formatCredits } from "../lib/billing";
import { useTheme } from "../lib/theme";

// Opened by the /usage command. Reads the caller's metered usage from the
// server (GET /api/billing/usage) and shows what's left. The endpoint reports
// credited and consumed units; remaining is the difference.
type Usage = { credited: number; consumed: number };

export function UsageDialog() {
  const theme = useTheme();
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const res = await client.api.billing.usage.$get();
        if (!res.ok) {
          setError(
            res.status === 401
              ? "Sign in first — run /login."
              : "Couldn't load usage.",
          );
          return;
        }
        setUsage(await res.json());
      } catch {
        setError("Couldn't reach the server — is it running?");
      }
    }
    load();
  }, []);

  return (
    <Dialog title="Usage">
      {error ? (
        <text fg={theme.danger}>{error}</text>
      ) : !usage ? (
        <text attributes={TextAttributes.DIM}>Loading…</text>
      ) : (
        <box flexDirection="column">
          <box flexDirection="row" gap={1}>
            <text attributes={TextAttributes.BOLD}>
              {formatCredits(usage.credited - usage.consumed)}
            </text>
            <text>credits remaining</text>
          </box>
          <text attributes={TextAttributes.DIM}>
            {formatCredits(usage.consumed)} used of{" "}
            {formatCredits(usage.credited)} purchased
          </text>
          {usage.credited === 0 && (
            <text attributes={TextAttributes.DIM}>
              Run /upgrade to buy credits.
            </text>
          )}
        </box>
      )}
    </Dialog>
  );
}
