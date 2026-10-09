import { hc } from "hono/client";
import type { AppType } from "@arthurcode/server";
import { getAccessToken, refresh } from "./auth";

// A fetch wrapper that attaches the signed-in user's bearer token to every
// request — RPC calls here, and the streaming chat turn (screens/chat.tsx) — and,
// on a 401, refreshes once and retries — so an expired or rotated access token
// recovers transparently instead of surfacing as an auth error.
// When signed out, requests go out without a token and the server answers 401,
// which callers surface as a "run /login" prompt.
// Cast to `typeof fetch` for hc: our wrapper omits the `preconnect` member that
// the full fetch type carries, which hc never calls.
export const authedFetch = (async (
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> => {
  const send = (token: string | null) => {
    const headers = new Headers(init?.headers);
    if (token) headers.set("Authorization", `Bearer ${token}`);
    return fetch(input, { ...init, headers });
  };

  const res = await send(await getAccessToken());
  if (res.status !== 401) return res;
  const refreshed = await refresh();
  return refreshed ? send(refreshed) : res;
}) as typeof fetch;

// The base URL lives here (one place); $url() keeps every consumer in sync.
//
// Which server to talk to, in priority order:
//   1. SERVER_URL        — set at runtime, so an installed binary can be pointed
//                          somewhere else without rebuilding.
//   2. BUILD_SERVER_URL  — injected by scripts/build.ts from SERVER_URL at build
//                          time, so a published binary works with no .env and no
//                          environment set at all.
//   3. localhost         — what a fresh checkout runs against.
//
// Both names are the same thing at different moments, which is why they share a
// suffix. BUILD_SERVER_URL is never set by a user; it only exists as a literal
// the bundler substitutes, and reads as `undefined` when running from source.
//
// Trailing slashes are trimmed: hc joins paths onto this, and a doubled slash
// would miss the route.
const SERVER_URL = (
  process.env.SERVER_URL ??
  process.env.BUILD_SERVER_URL ??
  "http://127.0.0.1:3000"
).replace(/\/+$/, "");

export const client = hc<AppType>(SERVER_URL, { fetch: authedFetch });
