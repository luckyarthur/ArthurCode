import { useEffect, useState } from "react";
import { TextAttributes } from "@opentui/core";
import { client } from "../lib/client";
import type { InferResponseType } from "hono/client";

type Totals = InferResponseType<typeof client.usage.$get>;

// Live tally of the server's local token audit (GET /usage). Polls on the same
// 3s cadence as ServerStatus; renders nothing until the first read lands so the
// footer doesn't flash a zeroed line on startup.
export function TokenUsage() {
  const [totals, setTotals] = useState<Totals | null>(null);

  useEffect(() => {
    const fetchTotals = () =>
      client.usage
        .$get()
        .then((res) => res.json())
        .then(setTotals)
        .catch(() => {});

    fetchTotals();
    const id = setInterval(fetchTotals, 3000);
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
