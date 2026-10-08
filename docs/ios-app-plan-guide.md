# Guide: How to Structure a Plan for an iOS App with a Backend Service

This guide explains **what a good plan looks like** when you're building an iOS app
backed by a server. It's a meta-document: it teaches you the *sections* a plan should
contain, *why* each one matters, and *what questions* each section must answer. Use it
as a checklist when writing the actual `plan.md` (see `ios-app-plan-example.md` for a
filled-in example).

A plan is not a design doc and not a backlog. It's the bridge between them: enough
architecture to be confident the pieces fit, broken into a sequence you can actually
execute and verify.

---

## The shape of a good plan

A plan for a client + backend product has **two halves that must stay in sync**:

1. The **iOS client** — what the user sees and touches.
2. The **backend service** — where data lives, where trust is enforced.

The contract between them (the API) is the single most important artifact. Most plan
mistakes come from designing the two halves independently and discovering at
integration time that they don't agree. So the plan is organized to lock the contract
*early* and let both halves be built against it in parallel.

A plan should read top-to-bottom as: **why → what → how → in what order → how do we know it works.**

---

## Required sections

### 1. Overview / Problem statement
**Answers: Why does this exist? Who is it for?**

- One paragraph on the problem and the target user.
- The "one sentence" description of the app.
- Success criteria — how you'll know the v1 is done and good.

Keep it short. If you can't state the problem in a few sentences, you're not ready to
plan the solution.

### 2. Scope: in / out
**Answers: What are we building *right now*, and what are we explicitly not?**

- A bulleted **In scope** list for v1.
- A bulleted **Out of scope / later** list.

This is the section that saves you. Every "wouldn't it be cool if…" goes in *Out of
scope* until v1 ships. An unbounded scope is the most common reason plans fail.

### 3. Architecture overview
**Answers: What are the major pieces and how do they connect?**

- A simple component diagram (even ASCII): iOS app ↔ API ↔ backend ↔ database, plus any
  third parties (auth provider, push service, object storage, payment).
- The tech choices for each box, with a one-line *why* for each non-obvious one.
- Where state lives. What's the source of truth.

You're proving the pieces fit, not specifying every detail. If a choice is risky or
contested, note the alternative you rejected and why.

### 4. The API contract  ← the most important section
**Answers: Exactly how do client and server talk?**

This is what lets the two halves be built in parallel. Specify:

- **Transport & format** — REST/JSON, GraphQL, gRPC. Pick one; justify briefly.
- **Auth scheme** — how a request proves who it is (e.g. bearer token in `Authorization`).
- **Endpoints** — for each: method, path, request shape, response shape, error cases.
  You don't need every field finalized, but the *core* resources must be nailed down.
- **Error model** — a consistent envelope (status code + machine-readable code + message).
- **Versioning** — how you'll evolve it without breaking shipped apps (`/v1/` prefix).

A short, concrete table of endpoints beats prose. Treat this section as a frozen
agreement: when it changes, both halves know to react.

### 5. Data model
**Answers: What entities exist and how do they relate?**

- The core entities (User, Post, Order, …) and their key fields.
- Relationships (one-to-many, etc.).
- Which fields are server-owned (IDs, timestamps) vs. client-supplied.
- Migration / schema-evolution strategy if relevant.

This usually mirrors the API resources. Keep the *canonical* model on the server; the
client model is a projection of it.

### 6. Backend service plan
**Answers: How is the server built and run?**

- Framework & language, project layout.
- Endpoint implementation order.
- Database choice and access layer (ORM/queries).
- AuthN/AuthZ enforcement — where the trust boundary is.
- Background jobs, third-party integrations.
- **Deployment & hosting** — where it runs, how it ships, env/secret management.
- Observability — logging, health checks, error tracking.

### 7. iOS client plan
**Answers: How is the app built?**

- UI framework (SwiftUI vs. UIKit) and minimum iOS version, with a one-line *why*.
- Architecture pattern (MVVM, TCA, etc.) — pick one and stay consistent.
- Screen-by-screen breakdown / navigation map.
- Networking layer — how it calls the API, where the base URL and token live.
- Local persistence & offline behavior (Core Data, SwiftData, none).
- State management and data flow.
- Handling of iOS specifics: push notifications, background refresh, deep links,
  Keychain for secrets, permissions prompts.

### 8. Cross-cutting concerns
**Answers: The things that touch both halves.**

- **Authentication flow** end-to-end: sign-up, login, token storage (Keychain),
  refresh, logout. Draw it as a sequence — this is where client and server interlock.
- **Security**: TLS, secret storage, input validation at the trust boundary, no secrets
  in the app binary, App Transport Security.
- **Error & empty states**: network loss, server errors, loading, empty data.
- **Privacy & compliance**: data collection, App Store privacy labels, GDPR/consent if
  relevant.

### 9. Milestones / phased build order
**Answers: In what order do we build, and what's shippable at each step?**

Break the work into phases where **each phase ends in something demonstrable**. A good
first milestone is an end-to-end "walking skeleton": one trivial feature wired from iOS
screen → API → DB → back. It de-risks the whole integration before you build breadth.

A typical progression:

1. **Walking skeleton** — one endpoint, one screen, real round-trip, deployed.
2. **Auth** — sign-up / login / token, end to end.
3. **Core feature** — the main thing the app does, full CRUD.
4. **Secondary features** — the rest of the in-scope list.
5. **Polish & hardening** — error states, edge cases, performance, observability.
6. **Ship prep** — App Store assets, TestFlight, privacy labels, production deploy.

For each milestone state: goal, the tasks, and the **demoable outcome**.

### 10. Testing & verification strategy
**Answers: How do we know each piece works?**

- Backend: unit tests for logic, integration tests for endpoints.
- iOS: unit tests for view models / logic, UI tests for critical flows.
- Manual verification checklist per milestone.
- How you'll test the *integration* (the API contract) — e.g. a shared set of example
  requests/responses both sides validate against.

### 11. Risks & open questions
**Answers: What could go wrong, and what don't we know yet?**

- A short list of the riskiest assumptions and your mitigation.
- Open decisions you're deferring, with a *by-when* if it blocks something.

Naming risks up front is a feature, not an admission of weakness. The plan that pretends
everything is certain is the one that slips.

---

## Principles that make a plan good

- **Lock the contract first.** The API is the agreement that lets both halves move in
  parallel. Design it before you build either side.
- **Vertical slices over horizontal layers.** Ship a thin end-to-end feature before
  building any layer fully. It surfaces integration problems while they're cheap.
- **Each milestone is demoable.** "Backend 80% done" is not a milestone; "you can log in
  and see your profile" is.
- **The server is the source of truth.** Enforce all trust and validation server-side;
  the client is a convenience, never the authority.
- **Scope ruthlessly.** v1 is the smallest thing worth shipping. Everything else is a
  later phase.
- **Make uncertainty explicit.** Write down what you don't know and when you'll resolve
  it, rather than planning around a guess.

---

## Quick checklist

Before you call a plan "done," confirm it answers:

- [ ] What is it, who's it for, when is v1 done?
- [ ] What's explicitly out of scope?
- [ ] What are the major components and how do they connect?
- [ ] What is the exact API contract (endpoints, auth, errors, versioning)?
- [ ] What is the data model and what's the source of truth?
- [ ] How is the backend built, deployed, and observed?
- [ ] How is the iOS app structured (UI framework, pattern, screens, networking)?
- [ ] How does auth work end to end?
- [ ] What are the phased milestones, each with a demoable outcome?
- [ ] How is each layer — and the integration — tested?
- [ ] What are the top risks and open questions?
