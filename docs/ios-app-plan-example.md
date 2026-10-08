# Plan: "Trailmark" — iOS app + backend service

> A worked example plan following the structure in `ios-app-plan-guide.md`.
> The product is illustrative (a hiking-trail journal). Swap in your own product;
> keep the section structure.

---

## 1. Overview

**Trailmark** lets hikers log the trails they've completed, attach a photo and notes,
and see their history. One sentence: *a personal logbook for hikes, synced across
devices.*

- **Target user:** casual-to-frequent hikers who want a private record of where they've been.
- **Success criteria for v1:**
  - A user can sign up, log a hike with title/photo/notes, and see their list of hikes.
  - Data persists server-side and survives reinstalling the app.
  - Works on iPhone, iOS 17+.

---

## 2. Scope

**In scope (v1)**
- Email/password auth.
- Create / view / delete a hike entry (title, date, notes, one photo).
- List of the user's own hikes, newest first.
- Photo upload.

**Out of scope (later)**
- Social features (following, sharing, public feed).
- Maps / GPS tracking.
- Editing an existing entry (delete + recreate for now).
- Android / web client.
- Offline editing & sync conflict resolution.

---

## 3. Architecture overview

```
┌────────────┐   HTTPS/JSON   ┌──────────────┐        ┌────────────┐
│  iOS app   │ ─────────────► │  API server  │ ─────► │ PostgreSQL │
│  (SwiftUI) │ ◄───────────── │   (Hono)     │        └────────────┘
└────────────┘                └──────┬───────┘
                                     │ presigned URLs
                                     ▼
                              ┌────────────┐
                              │ Object     │  (photos)
                              │ storage    │
                              └────────────┘
```

| Box | Choice | Why |
|-----|--------|-----|
| iOS client | SwiftUI, iOS 17+ | Modern, less boilerplate; 17+ is fine for the target audience. |
| API server | TypeScript + Hono | Small, fast, typed; matches existing team stack. |
| Database | PostgreSQL via Prisma | Relational data, mature, easy hosting. |
| Photo storage | S3-compatible object store | Don't put blobs in Postgres; serve via presigned URLs. |
| Auth | Server-issued JWT | Stateless, simple for a single client. |

**Source of truth:** the server. The app holds a cache only.

---

## 4. API contract  (frozen agreement — change deliberately)

- **Transport:** REST over HTTPS, JSON bodies.
- **Versioning:** all paths prefixed `/v1`.
- **Auth:** `Authorization: Bearer <jwt>` on every endpoint except sign-up/login.
- **Error envelope:** `{ "error": { "code": "string", "message": "human readable" } }`
  with an appropriate HTTP status.

| Method | Path | Body | Returns | Notes |
|--------|------|------|---------|-------|
| POST | `/v1/auth/signup` | `{ email, password }` | `{ token, user }` | 409 if email taken. |
| POST | `/v1/auth/login` | `{ email, password }` | `{ token, user }` | 401 on bad creds. |
| GET | `/v1/hikes` | — | `{ hikes: Hike[] }` | Caller's hikes, newest first. |
| POST | `/v1/hikes` | `{ title, date, notes }` | `{ hike }` | Returns hike with `id`. |
| GET | `/v1/hikes/:id` | — | `{ hike }` | 404 if not owner. |
| DELETE | `/v1/hikes/:id` | — | `204` | 404 if not owner. |
| POST | `/v1/hikes/:id/photo-url` | `{ contentType }` | `{ uploadUrl, photoUrl }` | Presigned PUT; client uploads directly. |

**Error codes:** `invalid_credentials`, `email_taken`, `not_found`, `validation_failed`,
`unauthorized`.

---

## 5. Data model

```
User
  id          uuid    (server)
  email       string  unique
  passwordHash string (server, never returned)
  createdAt   datetime (server)

Hike
  id        uuid     (server)
  userId    uuid     (server, from token — never client-supplied)
  title     string
  date      date
  notes     string?
  photoUrl  string?  (set after upload)
  createdAt datetime (server)
```

- One `User` → many `Hike`.
- `userId` is **always** taken from the authenticated token, never trusted from the body.
- Schema evolution via Prisma migrations.

---

## 6. Backend service plan

- **Layout:** Hono app, route groups per resource (`routes/auth`, `routes/hikes`),
  Zod schema per group for request validation, Prisma for DB access.
- **Endpoint order:** health → signup/login → hikes CRUD → photo presign.
- **AuthN/AuthZ:** JWT middleware populates `userId`; every hike query is scoped to it,
  so ownership is enforced by construction.
- **Validation:** Zod at every request boundary; no unchecked casts.
- **Photos:** server issues presigned PUT URLs; the blob never transits the API.
- **Deployment:** container to a managed host (Fly.io / Render); secrets via env vars;
  managed Postgres.
- **Observability:** request logging, `/health` endpoint, error tracking (Sentry).

---

## 7. iOS client plan

- **Framework:** SwiftUI, iOS 17+. **Pattern:** MVVM.
- **Navigation / screens:**
  1. Auth (sign up / log in toggle).
  2. Hike list (the home screen).
  3. Hike detail (view + delete).
  4. New hike (form + photo picker).
- **Networking:** a single `APIClient` actor; base URL from build config; token injected
  on every request.
- **Token storage:** Keychain (never `UserDefaults`).
- **Local cache:** in-memory for v1; list refetched on appear. (SwiftData deferred.)
- **iOS specifics:** PhotoPicker for image selection; ATS enforced (HTTPS only);
  permission prompt for photo library.

---

## 8. Cross-cutting concerns

**Auth flow (end to end):**
```
App launch ──► token in Keychain?
   │ no ──► show Auth screen ──► POST /signup|/login ──► store token in Keychain ──► Hike list
   │ yes ─► validate by calling GET /hikes ──► 401? ──► clear token, back to Auth
```

- **Security:** TLS only; secrets in Keychain; password hashed (argon2/bcrypt)
  server-side; all authorization checks server-side; no API secrets in the app binary.
- **Error/empty states:** loading spinner, "no hikes yet" empty state, network-error
  banner with retry, friendly message on server errors.
- **Privacy:** only email + user-entered content collected; App Store privacy labels
  filled accordingly; photos stored privately per user.

---

## 9. Milestones (each ends in something demoable)

1. **Walking skeleton** — `/health` + `GET /v1/hikes` (empty), deployed; iOS app shows
   an empty list pulled from the real server. *Demo: app talks to prod backend.*
2. **Auth** — signup/login endpoints + Keychain token + Auth screen.
   *Demo: create an account and stay logged in across launches.*
3. **Core feature** — create/list/delete hikes (no photo yet).
   *Demo: log a hike, see it in the list, delete it.*
4. **Photos** — presigned upload + display.
   *Demo: a hike with a photo, surviving reinstall.*
5. **Polish & hardening** — error/empty states, validation, logging, performance pass.
6. **Ship prep** — TestFlight build, App Store assets, privacy labels, production deploy.

---

## 10. Testing & verification

- **Backend:** unit tests for auth/token logic; integration tests hitting each endpoint
  against a test DB.
- **iOS:** unit tests for view models and `APIClient` decoding; UI test for the
  login → create-hike → see-it flow.
- **Integration:** a shared file of example request/response pairs per endpoint that both
  sides check against, so contract drift is caught early.
- **Per-milestone manual checklist:** documented in each milestone's PR.

---

## 11. Risks & open questions

| Risk / question | Mitigation / decision needed |
|-----------------|------------------------------|
| Presigned-URL flow is the least familiar piece. | Spike it in milestone 4; fall back to multipart-through-API if it slips. |
| JWT with no refresh = long-lived tokens. | Acceptable for v1; revisit refresh tokens before any sensitive data is added. |
| Hosting/cost choice not finalized. | Decide before milestone 1 deploy (Fly.io vs. Render). |
| No offline support — is that acceptable for launch? | Confirmed out of scope for v1; flagged for v2. |
