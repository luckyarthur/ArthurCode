import { useEffect, useState } from "react";
import { TextAttributes } from "@opentui/core";
import { z } from "zod";
import { client } from "../lib/client";
import { useTheme } from "../lib/theme";

// "checking" until the first poll lands (so the line shows `server: …` instead
// of flashing "offline" on startup); "offline" when /health can't be reached at
// all; otherwise the server is up and we also carry whether its database is
// reachable — the server can be up while the DB is down, which is exactly the
// case that makes POST /sessions fail. "unknown" is a server that answered but
// not with a health report (an error status, or an unexpected body).
type Health =
  | { state: "checking" }
  | { state: "offline" }
  | { state: "online"; database: "up" | "down" | "unknown" };

// What GET /health reports — validated, not trusted, like any response.
const healthSchema = z.object({ database: z.enum(["up", "down"]) });

export function ServerStatus() {
  const [health, setHealth] = useState<Health>({ state: "checking" });
  const theme = useTheme();

  useEffect(() => {
    async function check() {
      try {
        const res = await client.health.$get();
        const parsed = res.ok
          ? healthSchema.safeParse(await res.json())
          : undefined;
        setHealth({
          state: "online",
          database: parsed?.success ? parsed.data.database : "unknown",
        });
      } catch {
        setHealth({ state: "offline" });
      }
    }

    check();
    const id = setInterval(() => {
      check();
    }, 3000);
    return () => clearInterval(id);
  }, []);

  if (health.state === "checking") {
    return <text attributes={TextAttributes.DIM}>server: …</text>;
  }
  if (health.state === "offline") {
    return <text attributes={TextAttributes.DIM}>server: offline</text>;
  }
  if (health.database === "down") {
    // Server up, database unreachable: call it out (in red) so "couldn't start
    // a session" isn't mistaken for the server itself being down.
    return (
      <text attributes={TextAttributes.DIM}>
        server: ok · <span fg={theme.danger}>database: down</span>
      </text>
    );
  }
  return <text attributes={TextAttributes.DIM}>server: ok</text>;
}
