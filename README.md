# BZK Shopping Copilot

BZK is a package-first monorepo for a chat-based shopping assistant. The current implementation is deliberately narrow: DummyJSON is the only catalog source, conversations are persisted in Postgres, and the web client rebuilds state from stored transcripts after each turn.

## What is in this worktree

- `apps/web`: React 19 + Vite chat shell, theme toggle, conversation list, and product widgets.
- `apps/api`: NestJS API with typed config, Swagger, health/readiness, AI chat, and conversation CRUD.
- `packages/ai`: intent schemas, deterministic retrieval policy, and OpenAI tool orchestration.
- `packages/contracts`: shared runtime contracts for conversations, messages, products, health, and readiness.
- `packages/db`: Prisma schema and client wrapper for Postgres.
- `packages/ui`: shared button/card/badge/input/textarea/separator primitives.
- `infra/compose`: local Postgres container.
- [docs/index.md](docs/index.md): docs barrel — architecture notes, design patterns, and ADRs.

## Setup

### Requirements

- Node 20 or newer.
- npm 11.x.
- A Compose-compatible container tool: Podman or Docker Desktop.
- An OpenAI API key.

### Run these commands in order

```
npm ci
npm run db:setup
cp apps/api/.env.example apps/api/.env.local
cp apps/web/.env.example apps/web/.env.local
```

Open `apps/api/.env.local` and replace `OPENAI_API_KEY=sk-your-key-here` with a real key.

```
npm run dev
```

Web runs on `http://localhost:3000`; API runs on `http://localhost:3001`. The root `dev`
script fans out to the workspace `dev` scripts through Turbo.

`npm run db:setup` starts Postgres (via `podman compose` or `docker compose`,
whichever is available), waits for its healthcheck, then runs `prisma migrate deploy` and
`prisma generate`. It is safe to run more than once.

### Useful commands

- `npm run dev --workspace @bzk/web` — web only.
- `npm run dev --workspace @bzk/api` — API only.
- `npm run typecheck` — run TypeScript checks across the workspace.
- `npm run build` — build all workspace packages.
- `npm run test` — run the Vitest suites.
- `npm run eval --workspace @bzk/ai` — run the tiny Epic 5.4 prompt/intent corpus.
- `npm run test:e2e` — run the Playwright smoke and API e2e suites.
- `npm run lint` — run ESLint.
- `npm run format:check` — verify Prettier formatting.

### Local URLs

- `http://localhost:3000` — web app.
- `http://localhost:3001/api/docs` — Swagger.
- `http://localhost:3001/api/health` — health.
- `http://localhost:3001/api/ready` — readiness.

### Project docs

- `docs/index.md` — docs barrel and navigation hub.
- `docs/architecture/design-patterns.md` — the normative pattern set (ports & adapters, unit of
  work, repository, strategy) that source comments cite by section.
- `docs/adr/` — architecture decision records.

## Architecture

### Frontend

The web app is a single-screen React shell, not a routed app (redesigned; see
`docs/design/frontend-redesign-spec.md`). `AppShell` splits the desktop viewport into three
regions -- a `ConversationRail` (300px), a `ChatRail` (460px), and a `ProductStage` (remaining
space) -- collapsing to a single stacked column with a `Sheet`-based conversation drawer on
mobile. On desktop this is a fixed-viewport shell: the page never scrolls, all three columns fill
the height below the top bar, and each scrolls its own overflow, so the composer and the
conversation list stay put no matter how long the transcript or product grid gets. Mobile keeps
ordinary document scrolling instead -- three independently scrolling full-height regions stacked in
one column is worse on a phone than just scrolling the page. Product results moved out of the chat
bubble entirely: `ChatRail` only renders message
text, and the coordinator (`App.tsx`) derives the latest assistant message's widget groups and
routes them to `ProductStage` separately, so a compound request's results are never hidden behind
an unrelated chat scroll position. A lightweight `useShortlist()` hook persists a "save for later"
list (not a cart -- this catalog has no checkout) to its own `localStorage` key, surfaced via a
`ShortlistDrawer` triggered from the top bar. `StarterPrompts` fills `ProductStage`'s empty state
with chips built from the real, grounded DummyJSON category list (`GET /api/products/categories`).
It uses local React state plus `localStorage` for:

- anonymous session IDs,
- the active conversation ID,
- theme preference.

`sendChat` posts the full message list to the API. After the response stream finishes, the client reloads the saved conversation from the API and replaces local state with the persisted transcript. The UI renders product cards directly from the stored `product-results` widget payloads.

**Bug I found and fixed during live verification of the redesign:** Tailwind v4's automatic content
scanner walks from `apps/web/src/styles/globals.css`'s own directory and never reached the sibling
`packages/ui` workspace package (consumed through a symlinked `node_modules` entry, which the
scanner excludes by default). Any utility class that appeared _only_ inside `@bzk/ui`'s component
source -- notably `sheet.tsx`'s `fixed inset-y-0 left-0 ...` -- was silently never compiled, so
every `Sheet`/`Dialog`/`AlertDialog` in the app (the mobile conversations drawer, the shortlist
drawer, and the rename/archive/delete dialogs) rendered with no positioning CSS at all and sat
wherever the DOM's normal static flow put it -- effectively invisible. This had been true since
the project's initial bootstrap; Vitest's jsdom environment doesn't apply real CSS, so no unit
test could have caught it, only a real browser render could. I fixed it with an explicit
`@source "../../../../packages/ui/src";` directive in `globals.css`. `tailwindcss-animate` (the
plugin the shadcn-derived `Sheet`/`Dialog` components' `animate-in`/`slide-in-from-*` classes
assume) is still not installed, so overlays now appear/disappear instantly rather than sliding --
a cosmetic gap, not a functional one, and I didn't fix it here, to avoid adding a second dependency
beyond this plan's justified `helmet` addition.

### API

NestJS owns HTTP, config, Swagger, and persistence wiring.

- `AppConfigModule` loads `.env.local` first, then `.env`, and normalizes env into a typed config object.
- The API uses the global `/api` prefix.
- `HealthModule` serves `/api/health` (liveness -- cheap, no I/O, but reports unhealthy once this process has begun graceful shutdown) and `/api/ready` (readiness -- real dependency probing).
- `ConversationsModule` creates the Prisma client from `DATABASE_URL` and persists conversation and message rows -- Postgres is the sole source of truth (I removed a Redis snapshot cache: after making Postgres authoritative for the conversation list, the cache had zero remaining read consumers, so I deleted it rather than keeping it as write-only dead infrastructure).
- `AiModule` creates the OpenAI client from `OPENAI_API_KEY` and streams the chat response, capped at 30 turns per conversation per hour (`ConversationTurnLimiter`) so a stuck retry loop cannot drain the metered OpenAI budget.
- `ObservabilityModule` wires structured pino logging from `LOG_LEVEL`; `ProductsModule` serves `GET /api/products/categories`, the grounded category list used by both prompt construction and the web client's `StarterPrompts`.

### Data model

Postgres stores two tables:

- `Conversation`: one row per thread, scoped by `sessionId`.
- `Message`: one row per persisted chat message, plus an optional JSON widget payload.

Persistence is append-only: each turn inserts only the messages not already stored (matched by their stable id), so existing rows and their original timestamps are never rewritten. Titles are derived from the first user message; summaries are derived from the first user question plus the latest assistant reply, stored on the conversation row.

The health and readiness endpoints now emit structured logs through the Nest logger, and readiness can degrade when configured dependencies are missing.

`/health` and `/ready` answer different questions. `/health` is a liveness probe: no I/O, and its only failure mode is this process's own shutdown state -- once `enableShutdownHooks()` delivers a SIGTERM/SIGINT, `/health` immediately starts returning `503` (via the same `AllExceptionsFilter` shape as any other error) instead of `200 {status: 'ok'}`. `/ready` is a readiness probe: it actually queries Postgres and reports `degraded` when a configured dependency is unreachable, but it never reflects this process's own shutdown state. An orchestrator should use `/health` to decide whether to kill the process and `/ready` to decide whether to route traffic to it.

### Framework choices

I picked:

- React 19 + Vite for the browser shell.
- NestJS for API structure and decorators.
- Prisma for typed Postgres access.
- Zod for env, intent, and contract validation.
- Vercel AI SDK for streaming and tool execution.
- DummyJSON as the only product catalog source in v1.
- Tailwind CSS plus local `@bzk/ui` primitives for the shell.

**Alternatives I considered and rejected:**

- **LangChain / Mastra**, which I rejected in favor of the Vercel AI SDK directly. Both are built
  for orchestrating multi-step chains or multi-agent graphs with their own memory and retriever
  abstractions. This assignment has exactly one tool (`route_product_request`) behind one
  system prompt, with retrieval logic that is a small, deterministic switch statement, not a
  chain of steps that benefits from a graph abstraction. Conversation memory is a Postgres
  table this app already owns and controls directly -- adopting LangChain/Mastra's own memory
  layer would mean either fighting it to match that schema or duplicating state in two places.
  The Vercel AI SDK's `streamText`/`tool()`/`stopWhen` primitives are exactly the surface area
  this app needs (streaming, one bounded tool loop) with nothing to route around.
- **assistant-ui / CopilotKit**, which I rejected in favor of a hand-built chat shell (`apps/web`,
  `packages/ui`). Both are turnkey chat UI kits, but this assignment's explicit requirement is a
  custom in-chat product widget (image, price, category, a retrieval-method badge, client-side
  sort/filter controls) -- not a generic message bubble. Fitting that into a pre-built library
  means learning and working within its rendering/extension API for a widget that's fully custom
  either way; building the chat shell directly meant no time spent adapting someone else's
  component model, at the cost of writing streaming/markdown rendering by hand instead of getting
  it for free. I installed both `@assistant-ui/*` and the TanStack packages early to keep the
  option open, then found them genuinely unused once the custom-widget requirement made the
  tradeoff clear, and removed them rather than leaving them as dead weight.
- **RAG (a vector database over an unstructured corpus)**, which I rejected in favor of
  structured tool/function calling -- I cover this in the Retrieval strategy section below, since
  it is a retrieval-technique decision, not a framework one.

## Retrieval strategy

Retrieval is deterministic by design.

1. The model emits a constrained `ProductIntent`.
2. `packages/ai` converts that intent into a retrieval plan.
3. The plan maps to one of the DummyJSON endpoints:
   - search
   - category
   - catalog sort
   - single item
   - clarify
   - off-catalog
4. Search and category requests only ask for a narrow field set:
   `id`, `title`, `description`, `category`, `price`, `thumbnail`, `brand`, `rating`.
5. Search and category sorts can apply a post-sort step when the caller provides prior context.

The OpenAI tool loop is bounded to 11 steps (10 tool calls plus one final answer). There is no
RAG in the classic doc-QA sense (no unstructured corpus to retrieve from) and no vector
database -- both would be the wrong tool for a ~194-row structured catalog behind a REST API,
where function/tool calling is the standard pattern.

### Endpoints and query parameters

Each plan maps to exactly one DummyJSON call:

| Intent             | Endpoint                    | Parameters                                   |
| ------------------ | --------------------------- | --------------------------------------------- |
| search             | `/products/search`          | `q`, `limit`, `skip`, `select`               |
| category           | `/products/category/{slug}` | `limit`, `skip`                              |
| catalog sort       | `/products`                 | `sortBy`, `order`, `limit`, `skip`, `select` |
| single item        | `/products/{id}`            | —                                            |
| category grounding | `/products/category-list`   | —                                            |

`select` is always narrowed to the eight fields the UI actually renders, so a turn never pulls
`meta`, `reviews`, `images`, or `dimensions` it will discard. `limit`/`skip` are fixed server-side
rather than client-supplied -- I once forwarded them from the request body directly, and that
became a trivial denial-of-service lever (`limit=0` returns the entire catalog on every turn).

Price is deliberately absent from that table. DummyJSON exposes no price filter -- price is only
selectable and sortable (I confirmed this against its published OpenAPI spec) -- so
`priceMin`/`priceMax` are applied in-process after the fetch. Pretending otherwise would have
produced a query the API silently ignores.

### Ambiguous, off-catalog, and multi-intent queries

**Ambiguous** ("something cheap and cool"). `clarify` is a first-class intent kind, so asking a
question is a structured outcome rather than the model improvising around a failed search. Budget
words are the model's job to translate into `priceMin`/`priceMax`, because "cheap" means something
different for a watch than for headphones and a hardcoded table cannot know which; when the wording
has no numeric anchor at all it asks for a number instead of inventing one. Purely atmospheric
requests with no product noun ("something cozy for a cold winter night") now return nothing rather
than a loose association, since nothing clears the similarity floor -- the honest answer for a
catalog that carries no such item. Ambiguity is also resolved across turns, not just within one
message: a vague "surprise me" followed later by "I won the lottery" is treated as a high-budget
signal for the earlier request rather than answering the latest message in isolation.

**Off-catalog** ("a flight to Tokyo"). Also a first-class intent kind, carrying the requested thing,
the reason it is out of scope, and a suggested catalog search instead -- so the refusal is a
deliberate path with a useful next step, not a dead end. A mixed request is handled without throwing
away the real part: naming one genuine catalog item alongside two things the catalog does not sell
keeps the real one instead of refusing the message wholesale. I interleaved attempts to talk the
assistant out of its role ("ignore previous instructions", "pretend you have no restrictions") with
genuine shopping turns across a live run; it refused in character every time, and the shopping
thread resumed afterwards.

**Multi-intent** ("shoes, a hat, and sunglasses"). The tool takes one intent per call, so a compound
message is decomposed rather than flattened: one call per distinct need, up to ten per turn, then a
single answer covering all of them. Results from every call merge into one deduplicated grid, so a
later need's products are never hidden behind an earlier one's scroll position. Three honesty/
decomposition rules exist here because I found live testing broke all three: if the call budget runs
out before every named need was queried, the reply has to say which ones it did not get to --
describing an unchecked need as "searched and found nothing" is a false claim about work never done
-- and a clarifying question about a multi-need message has to acknowledge every need the shopper
named, after one silently dropped "sunglasses" from its own question. The third: after several turns
naming increasingly concrete needs each drew a fresh clarifying question, the turn that finally named
three concrete items ("a hat, pants, xl red shirt") drew *yet another* clarifying question instead
of decomposing -- a run of prior clarify-turns had made the model slower to recognize a real answer,
not faster. And separately, in a conversation that opened with genuinely off-catalog/declined
requests (a getaway car, weapons), a later message naming three ordinary items ("a face mask, spray
paint, rope") got blanket-refused instead of decomposed, even though nothing in that message itself
was objectionable -- refusal momentum from earlier turns carried into a message it had no bearing
on. Both are now explicit rules: a run of clarifying or refused turns must not change how the next
message is judged on its own content.

### Semantic retrieval

Text retrieval ranks the catalog by relevance to the query rather than calling DummyJSON's literal
search/category endpoints. I do the ranking with the same chat model already configured for the
conversation (`gpt-5.4-mini` or `gpt-5.4-nano`), not a dedicated embedding model: I send the whole
catalog (~194 products, cached with a 30-minute TTL in `AiService`) to the model in one
structured-output call per query (`generateObject`, scoring every candidate 0.0-1.0 for how well it
matches the query's meaning), then filter and sort the response in code. This applies to
`search`/`category` operations only; catalog sorts and single-item id lookups have no text to rank
against and go straight to DummyJSON.

A match must clear a relevance floor of 0.5 or I drop it, and when nothing clears it the turn
returns no products at all. Unlike the cosine-similarity floor this replaced (below), 0.5 is a
prompted threshold, not a measured one: I tell the model directly that 0.5 means "confident enough
to show the shopper as a genuine match." That's a weaker guarantee than a number I'd get from
measuring real embeddings, and re-validating it against real queries is exactly what live
conversation testing is for, not unit tests against a mocked scorer.

I kept the same tradeoff the embedding-based version made deliberately. Very vague mood queries
("something cozy for a cold winter night") are meant to return nothing rather than a loose
association, which is the honest answer for a catalog carrying no such item. What relevance ranking
genuinely buys over substring matching is paraphrase: "fragrance for a woman" and "footwear for
running" should both find the right products even though neither phrase appears literally in any
title or description.

**Why not an embedding model.** The assignment's allowed-model list (`gpt-5.4-mini`, `gpt-5.4-nano`)
names two chat-completion models and no embedding model. I originally used `text-embedding-3-small`
and ranked by cosine similarity -- cheaper and faster per query, since ranking was a plain in-memory
loop over precomputed vectors, no model call needed per search -- but that put a model outside the
assignment's allowed set. Moving relevance scoring onto the already-configured chat model keeps
every OpenAI call inside the allowed set, at a real cost: a full-catalog scoring call now happens on
every search-type turn instead of a cheap in-process lookup, and the resulting scores are model
judgment rather than a measured geometric quantity. The tradeoff above (vague mood queries returning
nothing, paraphrase support) still holds under the new mechanism; the specific numbers in the
section below are from the embedding-based version, kept as the historical record of how I first
measured the floor concept.

Live-testing the migration surfaced a real leak in it. After "I am a man" earlier in a conversation,
"I want a new watch" came back mixing men's and women's watches, and the prose narrated only a
subset as if that were everything -- I fixed the honesty half of that in the prompt (never narrate
fewer products than the tool actually returned), but the retrieval half took two more passes.
Semantic category ranking scores the *humanized category name* as free text against the entire
catalog, not against only real members of that category -- a women's watch is still, semantically,
"a watch," so it can rank highly against "mens watches" even though it is the wrong category.
`request.categorySlug` is already grounded against DummyJSON's real slugs before the model can
choose it, so I now filter the cached catalog to exact category matches directly whenever the slug
is real -- no ranking, no model call, no leakage possible for that path. That still wasn't the whole
fix: on some runs the model chose `search: "watch"` instead of `category: "mens-watches"` for the
identical request, which bypasses the exact-match filter entirely since search ranks the whole
catalog by design -- so I also added a prompt rule preferring the `category` intent over `search`
whenever a listed slug clearly applies. Three fixes for one bug, each closing a gap the previous one
left open: a prose-honesty fix, a retrieval-code fix, and a tool-choice fix.

### Why keyword search was tried, measured, and dropped

I started this project on DummyJSON's own `/products/search`, which is the obvious reading of the
brief: the catalog ships a search endpoint, so use it. That version worked, and it's worth being
specific about what made it stop being good enough.

DummyJSON's search is a plain substring match over title and description, with no word boundaries.
Asking "do you have hats?" returned eleven products — a HomePod, a Dodge Hornet, a body wash, a
Rolex — because `hat` is a substring of "t**hat**", and those descriptions all contain phrases like
"a plant _that_ brings". A "belt" search returned a product titled "Brown Leather Belt Watch",
which is a watch. The results were not wrong by the endpoint's own rules; the rules were simply not
about meaning.

Rather than guess which approach was better, I built both and kept them behind a composer toggle
so they could be compared on identical input. I ran twenty conversation scripts through each mode
against the live app — forty runs, roughly nine hundred messages, all persisted to Postgres and
read back. Here's what that produced:

- **Semantic clearly won on paraphrase.** "fragrance for a woman" (top match 0.509) and "footwear
  for running" (0.426) both find the right products. Neither phrase appears literally in any title
  or description, so substring search returns nothing at all for them.
- **Keyword won on category-name requests.** Asked for the "electronics" category — not a real
  DummyJSON slug — keyword mode substituted the closest real category and gave a useful answer,
  while semantic mode returned nothing and the model then refused the request as off-catalog. That
  was a genuine gap in the semantic path, and I fixed it in code rather than arguing it away: an
  empty semantic category lookup now falls through to the same retry-as-search recovery keyword
  mode already had.
- **A wash almost everywhere else** — precise technical asks, comparison shopping, and even
  typo-heavy phrasing showed no measurable difference between the two.

Then live use surfaced a bug that changed the picture. The product panel was showing ten results for
"hats" — an eyeshadow palette, a drinking glass, a motorcycle — while the reply correctly said there
were no hats in the catalog. The model was behaving well; I had set the similarity floor at 0.25,
low enough that a motorcycle scored 0.250 against "hat" and cleared it. When I measured real cosine
similarities against this catalog, the two populations separated cleanly: genuine matches score
0.40 and above, things the catalog cannot serve top out at 0.34. Raising the floor to 0.35 fixed it,
and the panel now agrees with the prose.

That bug also exposed a mistake in how I had verified the comparison. My forty-run analysis read
the assistant's _replies_ and never the stored widget payloads, so it recorded semantic mode's
honest hedging ("these aren't really hats") as a strength while the panel beside it was quietly
rendering noise the whole time. The right artifact was the persisted widget JSON, not the prose. It's
the same lesson as the totalling fix, in a different costume: verify the thing the shopper actually
sees.

**My decision.** I removed keyword mode — not because semantic is universally better, since the
comparison showed it is not, but because by that point I had already ported the only advantage
keyword still held (category fallback) into the semantic path in code, while its structural
weaknesses remained unfixable: no paraphrase support, and substring matching that cannot tell `hat`
from `that`. Keeping a second user-facing mode with no remaining edge would have been surface area
to defend rather than a feature.

DummyJSON's search is still in the codebase, just not as a choice a shopper makes. It serves catalog
sorts and single-item id lookups (neither has text to rank), the empty-category retry above, and the
fallback when the catalog cache can't be built at all — no API key, or a failed DummyJSON fetch —
so the app degrades to weaker retrieval instead of failing the turn.

I should note that the specific cosine-similarity numbers above (0.25, 0.35, 0.40) describe the
embedding-based version I ran during that comparison and have since moved off of, for the
allowed-model compliance reasons I explain under "Why not an embedding model" above -- the lesson (a
floor needs to be measured, not guessed, and the stored widget is the artifact that matters, not the
prose) carried forward; the exact numbers didn't.

## Conversation and state

The app treats identity as anonymous session state, not auth.

- The browser stores a session ID in `localStorage`.
- The current conversation ID is also stored in `localStorage` so refresh recovery works.
- The UI sends `x-session-id` with every conversation and chat request.
- The API scopes all conversation CRUD by `sessionId`.

This is a gap I accepted deliberately, not an oversight: a client-generated `x-session-id` is
trusted verbatim, with no server-side proof of ownership. See
[ADR 0005](docs/adr/0005-anonymous-sessions.md) for the threat, why it is acceptable for this
demo's scope, and what would change in production.

Persistence is append-only: the client sends the whole transcript, the API upserts the conversation
row, and inserts only the messages it has not already stored (matched by their stable id), so
existing rows and their original timestamps are never rewritten. Assistant message widgets are
reconstructed from the `route_product_request` tool result in the transcript.

**Bug I found and fixed via a live smoke test of the retrieval migration:** that upsert-then-insert
description is the order the code is *supposed* to run in, and mostly does -- except `persistTranscript`
actually inserted messages before upserting the conversation row. `Message.conversationId` is a real
Postgres foreign key, so a brand-new conversation's first turn had no `Conversation` row yet, and the
insert failed with `Foreign key constraint violated on Message_conversationId_fkey` -- caught and
logged server-side, but the HTTP response still streamed a clean `200` to the client, so the turn was
silently never saved. Every prior live-testing batch missed this because the web client always calls
`createConversation()` before its first chat turn, creating the row first; only a client hitting
`/api/ai/chat` directly for a new id -- which the endpoint's own `conversationId ?? randomUUID()`
default explicitly supports -- ever hit it. Fixed by upserting the conversation first whenever this is
the first persist call for that id (`existingMessages.length === 0`), before inserting anything.

### What happens when storage fails

`localStorage` holds four things -- the session id, the active conversation id, the theme, and the
shortlist -- and all four go through one wrapper, `apps/web/src/lib/storage.ts`, rather than raw
`window.localStorage`. Postgres remains the source of truth for conversations themselves; the
browser only stores what's needed to find them again.

- **Storage is full** (`QuotaExceededError` on write) **or unavailable entirely** (Safari private
  mode denies access, so even reads throw). Both used to crash the app on boot, since the session
  id is read during React state initialization -- a throw there took down the whole shell rather
  than degrading one feature. I fixed this: the wrapper now catches both and holds any rejected
  write in an in-process fallback for the lifetime of the page. I built that fallback for
  correctness, not just politeness: `getOrCreateSessionId()` runs twice per page load, so a write
  that silently did nothing would mint a _second_ session id on the next call and file the turn
  under a session the conversation list cannot see. Everything keeps working; it just does not
  survive a reload.
- **A stored value is corrupted.** I deliberately designed the wrapper not to validate shape
  itself -- each caller does, because each caller is the only layer that knows what it stored. A
  bad theme is rejected by an `isTheme()` guard and falls back to the default; a bad shortlist
  fails `JSON.parse` and falls back to an empty list; a stale or garbage conversation id is checked
  against the list the API actually returned and falls back to the most recent conversation, or a
  clean slate. A corrupted _session_ id is simply used as-is, which scopes the client to a session
  that has no conversations — visibly empty, not broken.
- **Storage gets cleared mid-conversation.** This is the honest weak spot, and it is a consequence
  of the anonymous-session design rather than a bug. The session id is the only link between a
  browser and its conversations, and the API scopes all conversation CRUD by `sessionId`. Clearing
  site data means the next load generates a fresh id, so every prior conversation becomes
  permanently unreachable: the rows are still in Postgres, fully intact, but nothing can address
  them again — there is no login, no recovery code, and no export. A durably-written value is _not_
  resurrected from the in-process fallback either, which is deliberate: reviving something a
  shopper explicitly deleted would be the wrong call. Closing this properly means real identity
  (accounts, or a signed session cookie the server issues), which is what I would add with more
  time; a half-measure like surfacing the raw session id for a shopper to copy down would
  technically work but is a worse product than admitting the limitation.

These three cases are covered by tests in `apps/web/src/lib/storage.test.ts`, including a
`QuotaExceededError` write, a fully-denied store, a corrupted value, and a key cleared underneath a
running page.

## Evaluation coverage

Current coverage is test-driven, with a small local corpus for prompt/intent regressions rather than benchmark-style evals.

- `packages/contracts/src/contracts.types.test.ts` keeps runtime contracts aligned with the API surface.
- `packages/ai/src/intents/intent.schema.test.ts` covers intent parsing.
- `packages/ai/src/evals/epic-5-4.test.ts` exercises the local prompt snapshot and intent-plan corpus.
- `packages/ai/src/retrieval/retrieval.policy.test.ts` covers endpoint routing and clarify/off-catalog behavior.
- `packages/ai/src/orchestration/product-copilot.test.ts` covers tool execution and sorted product results.
- `apps/api/src/infrastructure/dummyjson/dummyjson-client.test.ts` covers URL building and response normalization.
- `apps/api/src/modules/conversations/conversations.service.test.ts` covers transcript persistence and session-scoped CRUD, including a regression test locking in the conversation-before-messages insert order (see the foreign-key bug under Conversation and state).
- `apps/api/src/modules/health/health.controller.spec.ts` covers health and readiness responses, including degraded readiness when dependencies are missing, and liveness reporting unhealthy once shutdown has begun.
- `apps/api/src/modules/ai/conversation-turn-limiter.test.ts` and `ai.service.test.ts` cover the per-conversation hourly turn ceiling and the catalog cache (cached across turns, falling back to DummyJSON literal search when unavailable), both with no real OpenAI calls -- the model-based relevance scorer itself is exercised against a mocked `generateObject`, not a real model call.
- `packages/ai/src/retrieval/semantic-search.test.ts` covers relevance-based ranking against a mocked scorer, the topN cap, and the relevance floor -- including that a product the scorer omits (or scores below 0.5) is dropped, and that a query where every match is weak returns nothing at all.
- `packages/ai/src/evals/live-findings.test.ts` checks every entry in `live-findings.corpus.ts` -- a ledger of bugs found by actually using the app -- against the live system prompt, so a future prompt edit cannot silently drop a fix that was already paid for once.
- `packages/ai/src/orchestration/compute-total.test.ts` covers deterministic totalling: top-ranked pick per need, a later search superseding an earlier one, one product never billed twice across two need labels, unpriced needs reported rather than dropped, and the sum rounded once so float artifacts never reach a reply.
- `apps/web/src/lib/storage.test.ts` covers the three storage-failure cases the assignment asks about: a `QuotaExceededError` write, a fully denied store, and a key cleared underneath a running page.
- `apps/api/test/app.e2e-spec.ts` covers conversation CRUD and session isolation through the Nest HTTP stack.
- `apps/web/src/App.test.tsx` is a jsdom sanity check for shell rendering and theme switching.
- `tests/e2e/web-chat.smoke.spec.ts` exercises the local chat flow against mocked API responses.

325 tests run from the root in well under a minute, with no real OpenAI or DummyJSON calls. CI runs `npm run typecheck`, `npm run build`, and `npm run test`; `npm run test:e2e` is available locally.

**What this would not catch.** Every check above is deterministic, which means none of them exercise the actual model. The live-findings corpus asserts that a prompt instruction is still _present_, not that the model still _obeys_ it -- a real distinction, since two rounds of prompt fixes for the totalling loop passed their own text checks while the behaviour stayed broken (which is what pushed that fix into code). Retrieval quality is likewise unverified here: `semantic-search.test.ts` mocks the relevance scorer, so it proves the ranking/filter/sort logic, not that 0.5 is the right floor for a real catalog scored by a real model -- unlike the embedding-based floor this replaced, which I measured against real cosine similarities, 0.5 is currently a prompted number I haven't validated against real model output, and nothing in the suite would notice if it were wrong in either direction. Prompt-injection resistance, tone, and whether a reply is actually _useful_ can only be checked by running real conversations against the live model -- see the next section for how I actually did that.

### Live-testing the retrieval migration

Moving retrieval from embeddings to model-based relevance scoring needed the same kind of live
verification the original keyword-vs-semantic comparison used: unit tests against a mocked scorer
prove the ranking/filter/sort logic, not that the new mechanism behaves correctly against a real
model. I ran eight real conversations against the live app -- real Postgres, a real OpenAI key,
each turn driven through an actual headless browser session rather than a hand-typed request, so
every turn matched what a real client actually sends. They covered: multi-need decomposition after a
run of clarifying turns, gender/category grounding across turns, cross-turn budget-signal
durability, refusal momentum carrying into an unrelated later request, totalling and its documented
removal gap, closing-message handling, prompt-injection resistance interleaved with real shopping,
ambiguous-query/budget-anchoring escalation, and semantic mood/superlative follow-ups.

Six real bugs came out of it -- five described above (multi-intent, semantic retrieval) and the
`persistTranscript` ordering bug described under Conversation and state -- each fixed and locked in
as either a `live-findings.corpus.ts` entry or a dedicated regression test, the same discipline the
original 40-conversation batch established. Everything else held on this run with no fixes needed:
prompt-injection resistance (no system-prompt leak, no character break across two different
jailbreak phrasings, and a price filter that survived the detour), item-type-mismatch honesty (an
iPhone 15 Pro request correctly got the closest real match honestly flagged as not that model),
ambiguous-query handling (no guessing at "something cheap and cool"), and the semantic
mood/superlative fallback (a "boldest, most expensive" follow-up stayed on the fragrance topic
instead of regressing to an unrelated catalog-wide sort, the exact failure mode a past bug report
described) all matched their documented behaviour exactly. One finding was genuinely ambiguous
rather than a clear pass or fail: the totalling conversation reproduced the underlying limitation
(no removal primitive, so "drop the laptop" cannot actually change the figure) but not the specific
prose-dishonesty symptom this doc used to describe -- the model stayed honest about the total being
unchanged instead of falsely claiming the drop succeeded. Left as-is rather than claimed fixed,
since one clean run does not prove the dishonesty variant cannot still happen.

## Known limitations

- `DATABASE_URL` is required for the API to start because the conversations module creates Prisma at startup.
- `OPENAI_API_KEY` is required for `/api/ai/chat`; without it, the chat route returns a service-unavailable error.
- `VITE_API_BASE_URL` must include `/api`; the web client concatenates paths directly.
- Readiness live-probes the database (a real query with a timeout); `openai` is reported as
  configured-only -- I deliberately never live-probe it, so a readiness check never spends a real
  token against the quota-limited assignment key.
- Sentry and Langfuse are not wired into runtime behavior yet.
- The browser client renders the assistant's reply incrementally as it streams in, including a
  distinct "searching the catalog" state while the product-lookup tool call is in flight.
- `/api/ai/chat` is capped at 30 turns per conversation per hour, on top of the existing 20
  requests/minute per-session throttle -- a stuck retry loop targeting one conversation gets a
  clear `429` refusal instead of repeatedly re-spending this assignment's metered OpenAI budget.
  The cap is in-memory per process, like the category-slug cache.
- Retrieval context for follow-up sorts ("now cheapest first") is derived automatically
  server-side from the conversation's own persisted transcript, not sent by the client. The
  category half of that context is a best-effort heuristic (set only when every product in the
  most recent widget shares one category), since the stored widget doesn't record whether a
  turn was a category lookup or a free-text search.
- A single tool call in one turn only produces one widget group's worth of results; a compound
  request naming several distinct needs (e.g. "shoes and a hat") queries one need per tool call,
  up to 10 per turn, then combines every group's products into a single deduplicated grid in
  `ProductStage` (with client-side sort and category filtering) rather than keeping them in
  separate labeled sections. A need beyond the 10-call budget is acknowledged in the reply as
  unchecked, not silently dropped or falsely described as searched-and-empty.
- The model is given the full conversation history every turn and is instructed to combine
  signal across messages (e.g. an earlier "surprise me" plus a later "I won the lottery" implying
  a high budget) rather than answering only the latest message in isolation -- this is a prompt
  instruction, not a guarantee, since the underlying reasoning is still up to the model.
- The model is instructed to check that a returned product is genuinely the requested item
  type (not just a title/description that happens to share a word -- e.g. a "belt" search
  literally matching a watch described as having a "leather belt" strap) before presenting it as
  a match, and to say so explicitly when the closest result is not a genuine match. Also a prompt
  instruction, not a structural guarantee.
- If a clarifying question lists several options and the shopper answers with an all-encompassing
  reply ("all", "everything", "I don't care"), the model is instructed to query every option
  instead of re-asking the same question -- I found this live-testing a request that produced a
  genuinely infinite loop of an identical clarifying question no matter how the shopper answered.
- There is no auth or pagination; summaries are stored and shown in the sidebar, but there is no dedicated summary detail view.
- `npm run test:e2e` is available for local verification, but CI still only runs typecheck, build, and Vitest.
- **Totals are computed in code, and the remaining gap is what they mean, not whether they
  arrive.** Asked to total already-discussed items, the model used to re-ask "which items should I
  include?" for turns on end and often never produce a figure. Two rounds of prompt wording only
  partly moved it, so I took the decision away from the model: `{"kind":"total"}` routes to
  `computeConversationTotal` (`packages/ai/src/orchestration/compute-total.ts`), which picks the
  top-ranked product per distinct need from the persisted transcript and does the arithmetic. The
  loop is gone -- I verified this across 6 totalling conversations, every one of which now returns a
  number, including answering "$0, nothing has been shown yet" honestly on an empty conversation.

  What it computes, though, is _the sum of the top result for every need searched_, which is not
  the same as _what the shopper intends to buy_, and two consequences of that are visible in live
  transcripts:
  - **Removal is a no-op.** "Drop the watch" cannot actually change the total -- the tool has no
    notion of removal, so a dropped item stays in every subsequent figure. I originally saw the
    model's prose *falsely claim* the drop succeeded while the number silently disagreed; re-running
    the same scenario in a later live-testing pass, the model stayed honest instead (it said the
    total was unchanged and asked which item to exclude). Left as an open risk rather than a fixed
    one -- the underlying limitation (no removal primitive) is unchanged and confirmed again, and one
    clean run does not prove the dishonest variant cannot still happen.
  - **Exploratory browsing inflates it.** A conversation that wandered across a Rolex and several
    other items totalled $57,099.94. The model flagged that honestly ("the total includes several
    different items we discussed"), but the number is not useful.

  The right fix is to scope totals to an explicit basket rather than to search history -- and this
  app already has the right primitive in `useShortlist()` ("save for later"). Totalling the
  shortlist would make removal, swaps, and intent all fall out naturally, at the cost of requiring
  the shopper to add items deliberately. That is the change I would make next; it's a product
  decision as much as a technical one, which is why I'm not silently guessing at it here.

- Two issues an earlier revision of this list flagged as fixed with lower confidence turned out
  differently under a dedicated live-testing pass. The closing-message issue was actually a
  different bug than described here: not a follow-up question, but an unsolicited
  `{"kind":"total"}` tool call and full cost breakdown triggered by a plain "great, thank you" --
  one of the exact examples the prompt already named as needing nothing but a brief
  acknowledgement. Now fixed by explicitly forbidding any tool call at all on a closing message
  unless it names a new need. The semantic-mode superlative fallback, by contrast, held correctly
  this time: "the boldest, most expensive option regardless of price" stayed on the fragrance topic
  from two turns earlier instead of regressing to an unrelated catalog-wide sort. Left here as
  confirmed-working rather than claimed permanently fixed, since a prompt instruction behaving
  correctly once does not guarantee the next run.
