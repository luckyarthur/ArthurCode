import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { readAuth, saveAuth, clearAuth, type Auth } from "./config";
import { debugLog } from "./debug-log";

// Browser-based OAuth (Clerk, PKCE) for the CLI. `/login` opens Clerk's hosted
// sign-in in the browser; a throwaway loopback server catches the redirect;
// we finish the authorization-code + PKCE exchange locally and persist the
// tokens (lib/config). No client secret — this is a public client, which is why
// PKCE (not a secret) proves the exchange. All endpoints are discovered from the
// issuer's OIDC document, so only the issuer + client id need configuring.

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

interface Endpoints {
  authorizationEndpoint: string;
  tokenEndpoint: string;
}

// OIDC discovery, cached per process. Clerk publishes the authorize/token URLs
// (and more) at <issuer>/.well-known/openid-configuration.
let endpoints: Endpoints | null = null;
async function discover(issuer: string): Promise<Endpoints> {
  if (endpoints) return endpoints;
  const res = await fetch(new URL("/.well-known/openid-configuration", issuer));
  if (!res.ok) throw new Error(`OIDC discovery failed (${res.status})`);
  const doc = (await res.json()) as {
    authorization_endpoint?: string;
    token_endpoint?: string;
  };
  if (!doc.authorization_endpoint || !doc.token_endpoint) {
    throw new Error("OIDC discovery document is missing endpoints");
  }
  endpoints = {
    authorizationEndpoint: doc.authorization_endpoint,
    tokenEndpoint: doc.token_endpoint,
  };
  return endpoints;
}

// PKCE: a high-entropy verifier kept locally, and its SHA-256 challenge sent in
// the authorize request. Clerk ties the later code→token exchange to the
// verifier, so an intercepted code is useless without it.
function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, challenge };
}

interface CallbackResult {
  code: string;
}

// Spin up the loopback server and resolve once Clerk redirects to /callback.
// Validates `state` (CSRF), shows the browser a friendly "return to your
// terminal" page, then shuts the server down. Rejects on error, state mismatch,
// or timeout so `/login` never hangs forever.
function awaitCallback(
  port: number,
  expectedState: string,
  timeoutMs = 120_000,
): Promise<CallbackResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const page = (msg: string) =>
      new Response(
        `<!doctype html><meta charset="utf-8"><body style="font-family:system-ui;padding:3rem;text-align:center"><h2>LiteCode</h2><p>${msg}</p></body>`,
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
        const code = url.searchParams.get("code");
        const state = url.searchParams.get("state");
        if (error) {
          finish(() => reject(new Error(`authorization denied: ${error}`)));
          return page("Sign-in failed. You can close this tab.");
        }
        if (!code || state !== expectedState) {
          finish(() => reject(new Error("invalid callback (state mismatch)")));
          return page("Sign-in failed. You can close this tab.");
        }
        finish(() => resolve({ code }));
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

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  id_token?: string;
  expires_in?: number;
}

// The form-encoded token exchange, shared by the authorization-code and
// refresh-token grants.
async function tokenRequest(
  tokenEndpoint: string,
  params: Record<string, string>,
): Promise<TokenResponse> {
  const res = await fetch(tokenEndpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  if (!res.ok) throw new Error(`token endpoint returned ${res.status}`);
  return (await res.json()) as TokenResponse;
}

export interface SignedInUser {
  id: string;
  email?: string;
  name?: string;
}

// Decode a JWT payload without verifying — safe here because the token came
// straight from Clerk's token endpoint over TLS, and it's only used to show the
// user their own name/email. The server independently verifies the access token.
function decodeClaims(jwt: string): Record<string, unknown> {
  const payload = jwt.split(".")[1];
  if (!payload) return {};
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

const asString = (v: unknown): string | undefined =>
  typeof v === "string" ? v : undefined;

// Persist a token response, carrying prior fields forward when a grant omits
// them (a refresh may return no id_token and no new refresh_token). Returns the
// user for display.
function persist(tokens: TokenResponse, prior?: Auth): SignedInUser {
  const claims = tokens.id_token ? decodeClaims(tokens.id_token) : {};
  const fromToken = claims.sub
    ? {
        id: String(claims.sub),
        email: asString(claims.email),
        name: asString(claims.name),
      }
    : undefined;
  const user = fromToken ?? prior?.user;
  saveAuth({
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? prior?.refreshToken,
    expiresAt: tokens.expires_in
      ? Date.now() + tokens.expires_in * 1000
      : undefined,
    user,
  });
  return user ?? { id: "" };
}

// Open the given URL in the user's default browser (best-effort, detached).
function openBrowser(url: string): void {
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

// Run the full login: PKCE authorize → browser → loopback callback → code
// exchange → persist. Returns the signed-in user. Throws on any failure so the
// caller can toast the reason.
export async function login(): Promise<SignedInUser> {
  const { issuer, clientId, port, redirectUri } = oauthConfig();
  const { authorizationEndpoint, tokenEndpoint } = await discover(issuer);

  const { verifier, challenge } = pkcePair();
  const state = randomBytes(16).toString("base64url");
  const callback = awaitCallback(port, state);

  const authUrl = new URL(authorizationEndpoint);
  authUrl.search = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: "openid profile email offline_access",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  openBrowser(authUrl.toString());

  const { code } = await callback;
  const tokens = await tokenRequest(tokenEndpoint, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: clientId,
    code_verifier: verifier,
  });
  return persist(tokens);
}

// Exchange the stored refresh token for a fresh access token. Returns the new
// token, or null when there's nothing to refresh with or the grant fails (in
// which case the caller should treat the user as signed out).
export async function refresh(): Promise<string | null> {
  const auth = readAuth();
  if (!auth?.refreshToken) return null;
  try {
    const { issuer, clientId } = oauthConfig();
    const { tokenEndpoint } = await discover(issuer);
    const tokens = await tokenRequest(tokenEndpoint, {
      grant_type: "refresh_token",
      refresh_token: auth.refreshToken,
      client_id: clientId,
    });
    persist(tokens, auth);
    return tokens.access_token;
  } catch (error) {
    debugLog("token refresh failed", error);
    return null;
  }
}

// The current access token for attaching to requests, refreshing first if it's
// expired (30s skew). null when signed out or the refresh fails.
export async function getAccessToken(): Promise<string | null> {
  const auth = readAuth();
  if (!auth) return null;
  if (!auth.expiresAt || auth.expiresAt - 30_000 > Date.now()) {
    return auth.accessToken;
  }
  return refresh();
}

export function isSignedIn(): boolean {
  return readAuth() !== undefined;
}

export function currentUser(): SignedInUser | undefined {
  return readAuth()?.user;
}

export function logout(): void {
  clearAuth();
}
