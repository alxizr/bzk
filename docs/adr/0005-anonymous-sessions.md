# ADR 0005: Anonymous, client-generated sessions — accepted threat for this demo

## Decision

Keep `x-session-id` as a client-generated UUID, trusted verbatim by the API, with no
authentication and no server-side proof of ownership. Do not add an auth system to close this
gap for this assignment.

## The threat, stated plainly

- The API scopes every conversation to a `sessionId` (see
  `ConversationRepository.findById(id, sessionId)` and every other session-scoped query in
  `apps/api/src/modules/conversations/`), but that `sessionId` is whatever value the caller
  sends in the `x-session-id` header. Nothing on the server verifies the caller actually
  generated it or has any right to claim it.
- **Consequence:** any HTTP client that knows or guesses another session's UUID can read,
  rename, archive, or delete that session's conversations. UUIDv4 guessing is not practical
  (122 bits of entropy), but the ID is not treated as a secret anywhere either (it is stored in
  `localStorage`, sent over plain headers, and never rotated) — anyone who obtains it by any
  other means (a shared machine, a leaked log line, a browser extension) has full access.
- A missing or empty header collapses to a single shared `'anonymous'` session
  (`ai.controller.ts`'s `resolveSessionId`) — every client that omits the header sees and can
  mutate the same conversations as every other client that also omits it.
- There is no rate limit or ownership check independent of this header (E6-T4 rate-limits
  `/ai/chat` by this same session id, which is a spend control, not an access control — a
  session id, once known, still grants full read/write access to that session's data).

## Why this is acceptable here

- This is a take-home assignment: a local, single-user demo, run by one person against their
  own machine. There is no real multi-tenant data to protect, no real user base whose
  conversations could be read by another real user, and no production deployment.
- The assignment brief does not ask for authentication, and this project holds a standing rule
  against optional infrastructure — queues, vector databases, auth systems — unless something
  explicitly requires it, so an auth system needs a real driving requirement first
  — bolting on a login flow, JWTs, or a session-signing scheme here would be unrequested scope,
  not a defensible fix, and would cost real implementation time against a five-day deadline for
  a problem the assignment does not actually have.
- The alternative — silence about the gap — is the actual failure mode this ADR exists to
  prevent. A reviewer who finds `x-session-id` trusted verbatim and sees no acknowledgement of
  it reads that as an oversight. Stating it here, with the reasoning and the exact remediation
  path, reads as a scoping decision.

## What would change in production

If this app had real users and needed to actually protect one user's data from another, the
minimum viable fix is:

1. **Stop trusting a client-supplied identifier for anything security-relevant.** Replace
   `x-session-id` with a server-issued, signed session cookie (e.g. an HttpOnly, `Secure`,
   `SameSite=Lax` cookie containing a signed/encrypted session token) set on first contact and
   verified server-side on every request. The client never chooses or sees the raw value.
2. **Real authentication** for any deployment with actual distinct users — even a lightweight
   scheme (magic-link email, OAuth against an existing identity provider) is enough; the point
   is that _the server_, not the client, asserts which session belongs to which caller.
3. **Server-side ownership checks stay exactly where they are today** — every
   `ConversationRepository` method already takes a `sessionId` alongside the resource id
   (`findById(id, sessionId)`, etc.), so the _shape_ of the ownership check does not change.
   What changes is only where that `sessionId` comes from: derived from the verified
   session/auth context, never read off a client-controlled header.
4. **Rotate and expire sessions** — a production session should have a lifetime and a logout
   path, neither of which a single-user local demo needs.

None of this is implemented. The gap is real and intentional for this submission's scope, not
an oversight.

## Rejected alternative

Add a lightweight signed-cookie session (step 1 above) now, without full authentication.

**Rejected because:** even the "lightweight" version requires a signing secret, a cookie
lifecycle, and a decision about what happens when the signature doesn't verify — real surface
area for a control that protects nothing in a single-user local demo. It would also change the
API's request contract (a header today, a cookie tomorrow), which is exactly the kind of
unrequested scope this project warns against. Better to state the gap precisely than to build a
half-measure that looks like security but still has no real authentication behind it.
