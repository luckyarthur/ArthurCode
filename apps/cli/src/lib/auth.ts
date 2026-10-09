import { spawn } from "node:child_process";
import * as client from "openid-client";
import {
  readCredentials,
  saveCredentials,
  clearCredentials,
  type Credentials,
} from "./credentials";
import { debugLog } from "./debug-log";

// Browser-based OAuth (Clerk, PKCE) for the CLI, built on openid-client. The
// library owns the security-sensitive mechanics — PKCE verifier/challenge,
// authorize-URL assembly, code→token exchange, refresh, and response validation
// — while this module orchestrates the flow: open the browser, catch the
// redirect on a throwaway loopback server, and persist the session
// (lib/credentials). Public client — PKCE proves the exchange, so no client
// secret is stored anywhere. Endpoints come from OIDC discovery, so only the
// issuer + client id need configuring.

interface OAuthConfig {
  issuer: string;
  clientId: string;
  port: number;
  redirectUri: string;
}

// Resolved from apps/cli/.env (Bun auto-loads it). Throws a clear error if the
// instance isn't configured, so `/login` can report it instead of failing deep
// in the flow.
function oauthConfig(): OAuthConfig {
  const issuer = process.env.CLERK_ISSUER;
  const clientId = process.env.CLERK_OAUTH_CLIENT_ID;
  if (!issuer || !clientId) {
    throw new Error(
      "Clerk OAuth isn't configured — set CLERK_ISSUER and CLERK_OAUTH_CLIENT_ID in apps/cli/.env",
    );
  }
  const port = Number(process.env.CLERK_OAUTH_REDIRECT_PORT ?? 8976);
  return { issuer, clientId, port, redirectUri: `http://localhost:${port}/callback` };
}

// The discovered openid-client Configuration, cached per process. client.None()
// marks this a public client (token-endpoint auth "none"); discovery fetches the
// authorize/token/jwks endpoints from <issuer>/.well-known/openid-configuration.
let configuration: client.Configuration | null = null;
async function discover(
  issuer: string,
  clientId: string,
): Promise<client.Configuration> {
  if (!configuration) {
    configuration = await client.discovery(
      new URL(issuer),
      clientId,
      undefined,
      client.None(),
    );
  }
  return configuration;
}

// Spin up the loopback server and resolve with the full redirect URL once Clerk
// hits /callback. Shows the browser a "return to your terminal" page, then shuts
// down. Rejects on an explicit error or timeout so `/login` never hangs forever.
// State/CSRF and code validation are done by openid-client from this URL.
function awaitCallback(port: number, timeoutMs = 120_000): Promise<URL> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const page = (msg: string) =>
      new Response(
        `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:3rem;text-align:center"><h2>ArthurCode</h2><p>${msg}</p></body>`,
        { headers: { "content-type": "text/html; charset=utf-8" } },
      );

    const server = Bun.serve({
      port,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname !== "/callback") {
          return new Response("Not found", { status: 404 });
        }
        const error = url.searchParams.get("error");
        if (error) {
          finish(() => reject(new Error(`authorization denied: ${error}`)));
          return page("Sign-in failed. You can close this tab.");
        }
        if (!url.searchParams.get("code")) {
          finish(() => reject(new Error("invalid callback")));
          return page("Sign-in failed. You can close this tab.");
        }
        finish(() => resolve(url));
        return page("You're signed in. Return to your terminal.");
      },
    });

    const timer = setTimeout(
      () => finish(() => reject(new Error("timed out waiting for sign-in"))),
      timeoutMs,
    );

    // Settle once, and let the response flush before tearing the server down.
    function finish(done: () => void) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      setTimeout(() => server.stop(true), 750);
      done();
    }
  });
}

export interface SignedInUser {
  id: string;
  email?: string;
  name?: string;
}

const asString = (v: unknown): string | undefined =>
  typeof v === "string" ? v : undefined;

type Tokens = Awaited<ReturnType<typeof client.authorizationCodeGrant>>;

// Persist a token response, carrying prior fields forward when a grant omits
// them (a refresh may return no id_token and no new refresh_token). The id-token
// claims give the user's display info. Returns the user for display.
function persist(tokens: Tokens, prior?: Credentials): SignedInUser {
  const claims = tokens.claims();
  const fromToken = claims
    ? { id: claims.sub, email: asString(claims.email), name: asString(claims.name) }
    : undefined;
  const user = fromToken ?? prior?.user;
  const expiresIn = tokens.expiresIn();
  saveCredentials({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? prior?.refreshToken,
    expiresAt: expiresIn !== undefined ? Date.now() + expiresIn * 1000 : undefined,
    user,
  });
  return user ?? { id: "" };
}

// Open the given URL in the user's default browser (best-effort, detached).
// Exported because the billing flow opens a checkout page the same way — one
// helper rather than a second implementation (or an extra dependency).
export function openBrowser(url: string): void {
  const { command, args } =
    process.platform === "darwin"
      ? { command: "open", args: [url] }
      : process.platform === "win32"
        ? { command: "cmd", args: ["/c", "start", "", url] }
        : { command: "xdg-open", args: [url] };
  try {
    spawn(command, args, { stdio: "ignore", detached: true }).unref();
  } catch (error) {
    debugLog("failed to open browser", error);
  }
}

// Run the full login: discovery → PKCE authorize → browser → loopback callback →
// code exchange → persist. openid-client validates state and the response.
// Returns the signed-in user; throws on any failure so the caller can toast it.
export async function login(): Promise<SignedInUser> {
  const { issuer, clientId, port, redirectUri } = oauthConfig();
  const config = await discover(issuer, clientId);

  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState();

  const callback = awaitCallback(port);

  const authUrl = client.buildAuthorizationUrl(config, {
    redirect_uri: redirectUri,
    scope: "openid profile email offline_access",
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
  });
  openBrowser(authUrl.href);

  const currentUrl = await callback;
  const tokens = await client.authorizationCodeGrant(config, currentUrl, {
    pkceCodeVerifier: codeVerifier,
    expectedState: state,
  });
  return persist(tokens);
}

// Exchange the stored refresh token for a fresh access token. Returns the new
// token, or null when there's nothing to refresh with or the grant fails (in
// which case the caller should treat the user as signed out).
export async function refresh(): Promise<string | null> {
  const creds = readCredentials();
  if (!creds?.refreshToken) return null;
  try {
    const { issuer, clientId } = oauthConfig();
    const config = await discover(issuer, clientId);
    const tokens = await client.refreshTokenGrant(config, creds.refreshToken);
    persist(tokens, creds);
    return tokens.access_token;
  } catch (error) {
    debugLog("token refresh failed", error);
    // Clerk refused the refresh token itself — revoked, expired, or signed out
    // elsewhere — so the saved session can never work again. Forget it: the
    // user is plainly signed out, rather than every request retrying a dead
    // token. Any other failure (offline, Clerk down) keeps it for next time.
    if (
      error instanceof client.ResponseBodyError &&
      error.error === "invalid_grant"
    ) {
      clearCredentials();
    }
    return null;
  }
}

// The current access token for attaching to requests, refreshing first if it's
// expired (30s skew). null when signed out or the refresh fails.
export async function getAccessToken(): Promise<string | null> {
  const creds = readCredentials();
  if (!creds) return null;
  if (!creds.expiresAt || creds.expiresAt - 30_000 > Date.now()) {
    return creds.accessToken;
  }
  return refresh();
}

export function isSignedIn(): boolean {
  return readCredentials() !== undefined;
}

export function currentUser(): SignedInUser | undefined {
  return readCredentials()?.user;
}

export function logout(): void {
  clearCredentials();
}
