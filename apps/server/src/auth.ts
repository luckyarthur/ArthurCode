import { createMiddleware } from 'hono/factory'
import { createRemoteJWKSet, jwtVerify } from 'jose'

// Clerk auth for every route that touches user data. The CLI signs in through
// Clerk's OAuth (PKCE) flow and sends the resulting access token as
// `Authorization: Bearer <jwt>`. We verify that JWT against Clerk's published
// signing keys (JWKS) — no Clerk SDK, no shared secret — and expose the token's
// subject as the request's `userId`, which every handler scopes its queries to.

// Handlers read the authenticated user via `c.get('userId')`; a protected route
// group is `new Hono<AuthEnv>()` so that access is typed.
export type AuthEnv = { Variables: { userId: string } }

// What a 401 says. The CLI shows the server's { error } as is, so it names the
// fix: no token means never signed in (or signed out); a token that fails
// verification has expired or been revoked.
const SIGNED_OUT = 'Sign in first — run /login'
const EXPIRED = 'Your sign-in has expired — run /login'

// The OIDC issuer, e.g. https://<instance>.clerk.accounts.dev. Clerk publishes
// its signing keys at <issuer>/.well-known/jwks.json. CLERK_OAUTH_CLIENT_ID is
// optional: set it to also pin the token audience.
const ISSUER = process.env.CLERK_ISSUER
const AUDIENCE = process.env.CLERK_OAUTH_CLIENT_ID

// Built once, lazily. createRemoteJWKSet fetches and caches the key set and
// handles key rotation on its own, so we reuse a single instance per process.
let jwks: ReturnType<typeof createRemoteJWKSet> | null = null
function keySet(issuer: string) {
  if (!jwks) jwks = createRemoteJWKSet(new URL('/.well-known/jwks.json', issuer))
  return jwks
}

export const requireAuth = createMiddleware<AuthEnv>(async (c, next) => {
  if (!ISSUER) {
    // Misconfiguration, not a client error — say so plainly rather than 401.
    return c.json({ error: 'auth not configured: CLERK_ISSUER is unset' }, 500)
  }
  const header = c.req.header('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : ''
  if (!token) return c.json({ error: SIGNED_OUT }, 401)

  try {
    const { payload } = await jwtVerify(token, keySet(ISSUER), {
      issuer: ISSUER,
      ...(AUDIENCE ? { audience: AUDIENCE } : {}),
    })
    if (!payload.sub) return c.json({ error: EXPIRED }, 401)
    c.set('userId', payload.sub)
  } catch {
    // Bad signature / issuer / expiry. Clerk mints JWT access tokens by default;
    // if an instance is configured for opaque tokens instead, swap this for a
    // GET <issuer>/oauth/userinfo introspection call with the bearer.
    return c.json({ error: EXPIRED }, 401)
  }

  await next()
})
