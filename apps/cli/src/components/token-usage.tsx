import { useEffect, useState } from "react";
import { TextAttributes } from "@opentui/core";
import { z } from "zod";
import { client } from "../lib/client";

// The shape GET /usage answers with. Validated rather than trusted: the route
// requires sign-in, so a signed-out user gets a 401 with { error } instead, and
// rendering that as totals would throw and take the whole screen down.
const totalsSchema = z.object({
  totalTokens: z.number(),
  inputTokens: z.number(),
  outputTokens: z.number(),
  requests: z.number(),
});
type Totals = z.infer<typeof totalsSchema>;

// Live tally of the server's token audit for the signed-in user (GET /usage).
// Polls on the same 3s cadence as ServerStatus; renders nothing until a valid
// read lands — on startup, while signed out, or when the server is down — so
// the footer never shows a zeroed or broken line.
export function TokenUsage() {
  const [totals, setTotals] = useState<Totals | null>(null);

  useEffect(() => {
    async function fetchTotals() {
      try {
        const res = await client.usage.$get();
        if (!res.ok) {
          setTotals(null);
          return;
        }
        const parsed = totalsSchema.safeParse(await res.json());
        setTotals(parsed.success ? parsed.data : null);
      } catch {
        setTotals(null); // server unreachable
      }
    }

    fetchTotals();
    const id = setInterval(() => {
      fetchTotals();
    }, 3000);
    return () => clearInterval(id);
  }, []);

  if (!totals) return null;

  return (
    <text attributes={TextAttributes.DIM}>
      tokens: {totals.totalTokens.toLocaleString()} total ·{" "}
      {totals.inputTokens.toLocaleString()} in ·{" "}
      {totals.outputTokens.toLocaleString()} out · {totals.requests}{" "}
      {totals.requests === 1 ? "request" : "requests"}
    </text>
  );
}
