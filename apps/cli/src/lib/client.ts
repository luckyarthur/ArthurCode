import { hc } from "hono/client";
import type { AppType } from "@arthurcode/server";

export const client = hc<AppType>("http://127.0.0.1:3000/");
