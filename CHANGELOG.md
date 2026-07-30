# Changelog

A flat log of notable changes, newest first. No version headers or tags: that convention was tried,
went unfollowed for fifteen commits, and was dropped deliberately rather than half-kept.

- Fixed a closing/acknowledgement message ("great, thank you") triggering an unsolicited `total`
  tool call and cost breakdown instead of a plain acknowledgement -- found live-testing.
- Fixed a run of off-catalog/declined turns carrying refusal momentum into a later, unrelated,
  ordinary multi-item request instead of decomposing it normally.
- Fixed an established cross-turn interpretation (a high-budget signal) getting silently discarded
  by the next unrelated fact instead of combining with it.
- Fixed a clarify loop that kept re-asking even after a message finally named concrete product
  nouns, and a stated-gender preference never reaching category selection -- both closed with a
  prompt fix, a retrieval-code fix (exact category filtering for grounded slugs), and a tool-choice
  fix (prefer "category" over "search" when a slug clearly applies).
- Fixed a foreign-key violation that silently dropped a brand-new conversation's first turn
  whenever a client called `/api/ai/chat` before `createConversation()` -- the web client's own
  flow always calls it first, which is why this stayed hidden until a direct API smoke test.
- Replaced embedding-based semantic retrieval (`text-embedding-3-small` + cosine similarity) with
  relevance scoring by the same chat model already configured for the conversation -- the
  assignment's allowed-model list has no embedding model in it.
- Desktop is a fixed-viewport shell — all three columns fill the height and scroll their own
  overflow, so the composer and conversation list stay put no matter how long the transcript gets.
  Mobile keeps ordinary page scrolling.
- Removed the keyword/semantic toggle. Semantic ranking is the only text-retrieval strategy;
  DummyJSON's literal search remains the fallback when embeddings are unavailable, and still serves
  catalog sorts and single-item lookups.
- Raised the semantic similarity floor to 0.35 (measured, not guessed) so a need the catalog cannot
  serve returns nothing instead of ten weak matches. Fixed a reported bug where the product panel
  showed items the reply had explicitly disowned.
- Totals are computed in code from the products already shown, not by the model. Replaced a
  clarify-loop where asking for a running total could go many turns without ever producing a number.
- Routed all `localStorage` access through one wrapper. Quota-exceeded and storage-denied (Safari
  private mode) used to crash the app on boot, because the session id is read during React state
  initialization.
- Added semantic retrieval: the catalog is embedded once and ranked by cosine similarity, with no
  vector database — at ~194 products that is an in-memory loop.
- Added per-message copy buttons, and made the model state explicitly when the closest result is not
  genuinely the requested item type.
- Raised the multi-intent tool budget to ten calls per turn, combined every group's results into one
  deduplicated grid with client-side sort and category filters, and made Enter send.
- Removed the Redis conversation-snapshot cache. Once Postgres became authoritative for the
  conversation list it had no remaining readers, so it went rather than staying as write-only
  infrastructure.
- Made persistence append-only: each turn inserts only messages not already stored, so existing rows
  keep their original ids and timestamps.
- Added structured pino logging, degraded readiness reporting, and liveness that flips unhealthy once
  shutdown begins.
- Added an eval corpus for prompt/intent regressions, API e2e coverage for conversation CRUD and
  session isolation, and a Playwright smoke test for the local chat path.
- Added OpenAI tool-call orchestration over the typed DummyJSON client, with streaming output and
  explicit clarify / off-catalog / catalog-unavailable handling.
- Added the typed DummyJSON client, shared runtime contracts, conversation persistence and CRUD, the
  React chat shell with theme switching, and health/readiness endpoints.
