import { hc } from "hono/client";
import type { AppType } from "@arthurcode/server";
import { getAccessToken, refresh } from "./auth";

// A fetch wrapper that attaches the signed-in user's bearer token to every RPC
// call and, on a 401, refreshes once and retries — so an expired or rotated
// access token recovers transparently instead of surfacing as an auth error.
// When signed out, requests go out without a token and the server answers 401,
// which callers surface as a "run /login" prompt.
// Cast to `typeof fetch` for hc: our wrapper omits the `preconnect` member that
// the full fetch type carries, which hc never calls.
const authedFetch = (async (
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
export const client = hc<AppType>("http://127.0.0.1:3000/", {
  fetch: authedFetch,
});
