# Design patterns — normative contract

The pattern set this codebase commits to. Source comments cite this file by section (e.g.
`design-patterns.md §4`), so the section numbers are load-bearing.

Required patterns: **n-tier**, **hexagonal (ports & adapters)**, **dependency injection**,
**unit of work**, **repository**, **strategy**, **factory**, plus the additions in §7.

Scope decision (2026-07-25): **apply only where the work already touches code.** No
repo-wide refactor. §9 records the cost of that choice, because a half-patterned codebase reads
as inconsistency unless the boundary is deliberate and documented.

---

## §1 Resolving the n-tier / hexagonal tension — read first

These two are not the same idea and naïvely "doing both" produces mush. Sonnet must not
improvise this reconciliation.

- **N-tier** is horizontal: HTTP → application → domain → persistence, dependencies flowing
  downward. Its failure mode is the domain importing the database.
- **Hexagonal** is about the _edge_: the inside defines interfaces (**ports**); the outside
  (**adapters**) implements them and depends inward. Its failure mode is ceremony — a port per
  function.

**The binding reconciliation for this repo:** keep the n-tier layering _inside_ the hexagon, and
put ports at every process boundary. One sentence, and it decides every question below:

> Layers describe the inside. Ports describe the edge. Dependencies always point inward, and
> nothing inside the domain layer imports a framework or a driver.

Concretely, the dependency direction that must hold:

```
  HTTP / UI                     ← adapter (inbound)
     ↓ depends on
  application (use cases)       ← orchestrates; owns transactions
     ↓ depends on
  domain (entities, policies)   ← imports NOTHING but types
     ↑ implemented by
  ports (interfaces)            ← declared by application/domain
     ↑ implemented by
  infrastructure adapters       ← Prisma, Redis, OpenAI, DummyJSON, Express
```

**The single most important consequence:** a port is declared _by the layer that needs it_, not
by the layer that implements it. `ConversationRepository` lives with the application layer that
calls it, and the Prisma adapter depends on that interface — not the reverse. If Sonnet puts the
interface next to the Prisma implementation, the inversion has not happened and the pattern is
cosmetic.

### Why this matters here, not in the abstract

Finding **C3** is exactly this violation: `ConversationsService` — the persistence service —
instantiates a DummyJSON HTTP client and runs product searches. Under this contract that is
structurally impossible: the persistence adapter cannot reach a catalog port, because it has no
inward reference to one. **The pattern is not decoration; it is the thing that would have
prevented the worst bug in the repo.** Say exactly that in the README (E10).

---

## §2 Target structure (API)

Applied incrementally. A directory appears when a task needs it — do not scaffold empty folders
(the repo already has seven `export {}` barrels from exactly that habit; finding M3).

```
apps/api/src/
  modules/<feature>/
    <feature>.controller.ts        inbound adapter — HTTP only, no logic
    application/
      <use-case>.use-case.ts       one class per operation; owns the unit of work
      ports/
        <name>.port.ts             interface + DI token (see §3)
    domain/                        entities, value objects, policies — zero framework imports
  infrastructure/
    prisma/                        outbound adapter implementing repository ports
    redis/                         outbound adapter implementing cache port
    dummyjson/                     outbound adapter implementing catalog port
    openai/                        outbound adapter implementing model port
```

`packages/ai` is already close to correct: `ProductCatalogClient` is a port, and
`createDummyJsonClient` in `apps/api` is its adapter. **Keep that. Do not "improve" it.** It is
the one place the existing code got hexagonal right, and it is worth citing in the README.

### Allowed-imports matrix — enforce, do not trust

| Layer               | May import                                               | Must never import                                                      |
| ------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------- |
| `domain/**`         | types, `zod`                                             | `@nestjs/*`, `@prisma/client`, `ioredis`, `ai`, `express`, any adapter |
| `application/**`    | domain, own ports, `@nestjs/common` (DI decorators only) | `@prisma/client`, `ioredis`, `ai`, `express`, any adapter              |
| `*.controller.ts`   | application, contracts                                   | `@prisma/client`, `ioredis`, `ai` directly                             |
| `infrastructure/**` | ports, drivers, contracts                                | other features' internals                                              |

**Make this machine-checkable.** Add `no-restricted-imports` rules to
`packages/config/eslint/index.mjs` encoding the matrix (see E12-T3). A pattern that only exists
in prose will be violated within a week — and this repo's own earlier written conventions
produced empty barrels while the 1346-line `App.tsx` ignored them. Lint is the difference
between a convention and a rule.

---

## §3 Dependency injection — the part Sonnet will get wrong

NestJS provides the container, so "we use DI" is already trivially true. It is also currently
**dependency injection without dependency inversion**: consumers depend on concrete classes.

```ts
// current — apps/api/src/modules/conversations/conversations.service.ts
@Inject(PrismaClient) private readonly db: PrismaClient,
@Inject(RedisConversationSnapshotStore) private readonly snapshotStore: RedisConversationSnapshotStore,
```

`PrismaClient` and `RedisConversationSnapshotStore` are concrete classes used as runtime tokens.
Swapping either means changing the consumer. That is the pattern failing silently.

**TypeScript interfaces do not exist at runtime, so they cannot be DI tokens.** The required
idiom — use it every time:

```ts
// application/ports/conversation-repository.port.ts
export interface ConversationRepository {
  findById(id: string, sessionId: string): Promise<Conversation | null>;
  // …
}

export const CONVERSATION_REPOSITORY = Symbol('ConversationRepository');
```

```ts
// consumer — depends on the interface, not the implementation
constructor(
  @Inject(CONVERSATION_REPOSITORY)
  private readonly conversations: ConversationRepository,
) {}
```

```ts
// module — binds the token to an adapter
providers: [
  { provide: CONVERSATION_REPOSITORY, useClass: PrismaConversationRepository },
];
```

**Rules:**

- Every port gets a `Symbol` token colocated with its interface. Never a `string` token
  (collision-prone), never the implementation class as its own token.
- The existing `APP_CONFIG` token (`app-config.token.ts`) is the correct pattern already —
  follow it.
- `@Optional() @Inject(APP_CONFIG)` in `ConversationsService` with a `?? 'https://dummyjson.com'`
  fallback is **not** acceptable under this contract: a use case with an optional config
  dependency and a hardcoded default has no contract at all. That fallback disappears with C3
  (E2-T5) — do not preserve it.
- **Constructor injection only.** No property injection, no service locator, no `app.get()`
  outside `main.ts`.

---

## §4 Repository

**Binds to:** E5-T1, E5-T3, E5-T6, E5-T8, E7-T1, E7-T2.

Ports required: `ConversationRepository`, `MessageRepository`. Prisma appears **only** inside
`infrastructure/prisma/*`.

**Rules:**

- Repositories take and return **domain types**, never Prisma types. No `Prisma.InputJsonValue`
  above the adapter — that leak exists today at `conversations.service.ts:228`.
- Query intent goes in the method name (`findActiveBySession`), not in a leaked filter object. Do
  not accept a Prisma `where` clause as a parameter; that reimplements Prisma behind a facade and
  buys nothing.
- Session scoping is part of every signature. `findById(id, sessionId)` — ownership must be
  impossible to forget, which is what makes H12 a stated design choice rather than an accident.
- Do **not** add a generic `Repository<T>` base class. One interface per aggregate. A generic
  base tempts callers into leaking query builders through it.

**The payoff, and why this is worth the indirection:** E7-T1 deletes a **797-line hand-rolled
Prisma fake** (`{} as PrismaClient` plus reimplemented `upsert`/`deleteMany`/`$transaction`
semantics). With a repository port, the test double is an in-memory class implementing an
interface the compiler checks — perhaps 60 lines, and it cannot drift from the real
implementation's contract. That is the strongest single argument for the whole pattern set and it
belongs in the README verbatim.

---

## §5 Unit of Work

**Binds to:** E5-T1, E5-T2, E5-T10, E5-T11.

Today the transaction is inline in the service (`conversations.service.ts:191`,
`this.db.$transaction(async (tx) => …)`). That is Prisma in the application layer.

Required port:

```ts
export interface UnitOfWork {
  run<T>(work: (repos: TransactionalRepositories) => Promise<T>): Promise<T>;
}
export const UNIT_OF_WORK = Symbol('UnitOfWork');
```

**Rules:**

- The use case declares the atomic boundary; only the adapter knows it is a Prisma interactive
  transaction.
- Repositories obtained inside `run()` are transaction-scoped. Never mix a transactional repo
  with a non-transactional one in the same boundary.
- **Side effects that are not transactional must sit outside `run()`.** Specifically the Redis
  snapshot write: today `snapshotStore.upsertConversation` runs _after_ the transaction commits
  with no compensation if it fails — one of the roots of C7. Under this contract that ordering
  becomes explicit and the failure has to be handled (E5-T10), not ignored.
- Nested `run()` calls are forbidden. If two use cases need one transaction, that is one use case.

**Honest cost:** for E5-T1 (append-only writes) the UoW is one extra indirection over a call that
already worked. Its value is that E5-T10/T11 — persistence failure visibility and the
persist/read race — become expressible at all. Without a UoW those tasks have nowhere to live.

---

## §6 Strategy + Factory

**Binds to:** E4-T1, E4-T3, E4-T4, E4-T5, E4-T9.

`resolveProductRetrievalPlan` (`packages/ai/src/retrieval/retrieval.policy.ts`) is a ~100-line
switch over `intent.kind` with a nested second switch inside `resolveSortRetrievalPlan`, plus a
third switch over `request.operation` in `product-copilot.ts:105`. Three switches over the same
taxonomy, in two files.

Required shape: one strategy per intent kind (`search`, `category`, `sort`, `single-item`,
`clarify`, `off-catalog`), resolved by a registry keyed on `kind`.

```ts
export interface RetrievalStrategy<I extends ProductIntent = ProductIntent> {
  readonly kind: I['kind'];
  plan(
    intent: I,
    context: ProductRetrievalContext,
    options: ProductRetrievalOptions,
  ): ProductRetrievalPlan;
}
```

**Rules:**

- The factory is a **registry keyed by `kind`**, exhaustively typed so a new intent kind fails to
  compile until a strategy exists. That compile-time exhaustiveness is the entire point; a
  `Map<string, Strategy>` with a runtime `throw` is a downgrade from the current `switch`, which
  at least gets narrowing. **If the registry cannot be made exhaustive at the type level, keep
  the `switch` and report that** — do not ship a weaker structure and call it a pattern.
- Strategies must stay **pure**: intent + context → plan. No I/O. Execution stays in the
  orchestrator. This is what keeps the existing fast unit tests fast.
- Sorting (`sortProductCards`) is a second, smaller strategy family (`title` / `price` /
  `rating`) — the same pattern, and it removes another switch.

**Why it earns its place:** E4-T1 (price bounds) currently means editing two switches and a type
union in three files. As strategies it means editing the two strategies that support price. E4-T5
(multi-intent) becomes a composite strategy rather than a special case bolted onto the switch.

---

## §7 Additional patterns — proposed, with the reasoning

Requested "anything else you think is suitable." These earn their place against specific
findings. Each is a `DECISION REQUIRED` unless marked mandatory.

### 7.1 Adapter + Anti-Corruption Layer — **mandatory** (already partly present)

DummyJSON wire types must never reach the domain. `dummyjson-client.types.ts` (`*Wire` types)
plus `toProduct`/`toProductCard` already do this correctly. Formalise the naming rule: wire types
never escape `infrastructure/`. Directly relevant to **M7**, where duck-typed tool output
(`as { type?: string; state?: string; output?: unknown }`) leaks an untyped shape into the mapper.

### 7.2 Mapper / three-model separation — **mandatory**

Three distinct models, never conflated: **wire** (DummyJSON, OpenAI), **domain** (entities), and
**contract** (`packages/contracts`, the API's published shape). `conversations.mapper.ts` already
does contract mapping; the rule is that every crossing is an explicit function, and no type
serves two roles. Prevents the failure where a DummyJSON field rename silently changes the
public API.

### 7.3 Result / typed errors at the tool boundary — **recommended, high value**

E4-T9 requires catalog failure to become _speech_ rather than a 500. A tool `execute` that
throws breaks the model loop; one that returns a typed
`{ kind: 'catalog-unavailable', … }` lets the assistant apologise. `ProductCopilotExecutionResult`
is **already a discriminated union** (`request` | `clarify` | `off-catalog`) — extending it is
this pattern, not a new one. Keep exceptions for programmer error and HTTP-layer faults; use
typed results across the model boundary. Cheap, and it fixes a real failure mode.

### 7.4 Resilience: timeout + bounded retry — **recommended, scoped**

E4-T8. `timeoutMs` is already plumbed through `createDummyJsonClient` and **no caller passes it**.
A timeout plus two retries on network/5xx only. **Do not add a circuit breaker** — one upstream,
one process, a local demo; a breaker is unjustifiable ceremony and a reviewer will say so.

### 7.5 Specification pattern for price/attribute filters — **reject**

Tempting for E4-T1. Rejected: the filter is `products.filter(p => p.price <= max)`. A
Specification class hierarchy for one predicate is the clearest possible over-engineering signal
in a take-home. Revisit only if filters become composable and user-authored.

### 7.6 Observer / domain events — **reject for now**

`@nestjs/event-emitter` is installed and unused (M1). Rejecting it matters: fire-and-forget
events are _the same failure shape_ as H14 and C7 — an async side effect whose failure nobody
observes. Adding an event bus to a two-endpoint app would reintroduce, as architecture, the bug
class this remediation is removing. Either remove the dependency (E8-T2) or justify it; do not
adopt it silently.

### 7.7 Singleton — **reject as an explicit pattern**

NestJS providers are already singletons by scope. Hand-rolled singletons or module-level mutable
state are forbidden. Note the existing offender: `RedisConversationSnapshotStore` holds an
unbounded module-lifetime `Map` (C7/E5-T7) — that is the anti-pattern, not the pattern.

### 7.8 CQRS with an event store — **reject**

Use-case classes per operation (§2) give the readable half of CQRS. Full command/query
segregation with separate models and an event store is disproportionate to five endpoints, and
this project deliberately avoids infrastructure nobody asked for.

---

## §8 Pattern → task binding

The patterns are not a parallel workstream. Each attaches to tasks that were already happening.

| Pattern                  | Tasks                                    | What changes in the task                                                                         |
| ------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Hexagonal + n-tier       | E2-T5, E5-_, E6-_                        | C3's catalog-in-persistence becomes structurally impossible, not just deleted                    |
| DI with interface tokens | E12-T1, E5-T1, E5-T6, E7-T1              | `@Inject(PrismaClient)` → `@Inject(CONVERSATION_REPOSITORY)`                                     |
| Repository               | E5-T1, E5-T3, E5-T6, E5-T8, E7-T1, E7-T2 | Prisma confined to `infrastructure/prisma/`; the 797-line fake becomes a ~60-line in-memory repo |
| Unit of Work             | E5-T1, E5-T2, E5-T10, E5-T11             | `$transaction` leaves the service; non-transactional side effects become explicit                |
| Strategy + Factory       | E4-T1, E4-T3, E4-T4, E4-T5               | Three switches over `intent.kind` collapse into a typed registry                                 |
| Adapter / ACL            | E2-T8, E4-T3, E4-T8                      | wire types cannot escape `infrastructure/`                                                       |
| Mapper (3 models)        | E2-T8, E2-T9                             | Zod-validated crossings replace hand-rolled `typeof` guards                                      |
| Result / typed errors    | E4-T9, E5-T10                            | tool `execute` returns typed failure instead of throwing                                         |
| Use-case classes         | E6-T1, E5-T1                             | controllers get thin; the transaction boundary gets a home                                       |

**Ordering constraint:** E12 (§10) must land before E5-T1, E5-T6, E7-T1, and E4-T1, because those
tasks consume ports that do not exist yet. Everything in E0, E1, E2 (except E2-T5's placement),
E3, E8, and E11 is independent of the patterns and should not be delayed by them.

---

## §9 The cost of "only where remediation touches"

This is the right call for a five-day deadline, and it has a consequence that must be owned
rather than discovered by a reviewer: **the codebase will be half-patterned.**
`ConversationsService` becomes use-cases-plus-repositories while `HealthController` stays a plain
Nest controller and `AiService` keeps constructing its catalog client directly.

Two ways that reads:

- _"They applied structure where it paid and left the rest simple"_ — judgment.
- _"They started a refactor and stopped"_ — inconsistency.

The difference is entirely whether it is written down. Therefore, **mandatory**:

- **E12-T5** — an ADR (`docs/adr/0006-architecture-patterns.md`) stating the pattern set, the
  reconciliation in §1, and explicitly which modules are in scope and which are deliberately left
  plain, with the reason.
- **E10-T6** — the half-patterned boundary is listed in README §Known limitations as a deliberate
  choice.
- **E10-T9** — every pattern gets a paragraph: what it cost, what it bought, where it would break.
  Any pattern that cannot get an honest paragraph should be removed from the code.

**The trap to avoid:** this assignment rewards judgment, and heavy layering in a small take-home
is read as over-engineering by default. Seven patterns across ~5000 lines needs a defence, and
"they are best practice" is not one. The defence that works is the concrete one: _C3 happened
because persistence could reach the catalog; the 797-line Prisma fake existed because there was
no repository port to fake._ Both are real bugs in this repo, both are structurally prevented,
and that is an argument a reviewer cannot dismiss.

If a pattern cannot be tied to a finding it prevents, **it should not be in the code.** That test
is what separates this from cargo cult, and Sonnet should apply it before adding anything not
listed above.

---

## §10 New epic E12 — port scaffolding (prerequisite)

The scope decision was "no separate refactor epic," and this is not one: it is the minimum shared
vocabulary the other epics import. Nothing here changes behaviour, and every task is verified by
`typecheck` + existing tests staying green.

| ID     | Task                                                                                                                                                                                                                                            | Est. | Verify                                                                                                                                            |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| E12-T1 | Define `ConversationRepository`, `MessageRepository`, `UnitOfWork`, `ConversationSnapshotCache` port interfaces + `Symbol` tokens under `modules/conversations/application/ports/`. **Interfaces only — no implementations.**                   | 2h   | `turbo run typecheck --force` green; no runtime behaviour change (`git diff` touches no existing file except barrels)                             |
| E12-T2 | Implement `PrismaConversationRepository`, `PrismaMessageRepository`, `PrismaUnitOfWork` in `infrastructure/prisma/`; bind tokens in `ConversationsModule`. Keep `ConversationsService` working by delegating to them — **no logic change yet.** | 4h   | full gates green; a live conversation CRUD round-trip still works                                                                                 |
| E12-T3 | Encode the §2 allowed-imports matrix as `no-restricted-imports` in `packages/config/eslint/index.mjs`                                                                                                                                           | 2h   | add a temporary `import { PrismaClient } from '@prisma/client'` to an `application/` file → **expect lint error**; then remove it                 |
| E12-T4 | Extract the retrieval strategy registry (§6) with the six existing intent kinds. **Pure move — no new behaviour.**                                                                                                                              | 3h   | `turbo run test --force --filter=@bzk/ai` green **with no test edits**; adding a 7th `kind` to the union fails to compile until a strategy exists |
| E12-T5 | ADR `docs/adr/0006-architecture-patterns.md` — pattern set, §1 reconciliation, in-scope vs deliberately-plain modules, and the rejected patterns from §7 with reasons                                                                           | 1.5h | ADR exists and every claim traces to a finding ID                                                                                                 |

**Total ≈ 12.5h.** Against a five-day budget that is meaningful; §11 places it.

**Guardrail for all of E12:** these are refactors with **zero behaviour change**. If any existing
test needs its assertions edited, the task has changed behaviour — **stop and report.** That rule
is what makes a structural change safe to do before the functional fixes in E5 and E7.

**Status (2026-07-26):**

- **E12-T1 — DONE.** `ConversationRepository`, `MessageRepository`, `UnitOfWork` (+
  `TransactionalRepositories`), `ConversationSnapshotCache` interfaces and `Symbol` tokens added
  under `apps/api/src/modules/conversations/application/ports/`. Purely additive — `git status`
  showed only new files, no existing file touched. `turbo run typecheck --force` green.
- **Documented deviation, not silently absorbed:** E4-T1/T3/T4/T5/T9 already shipped as plain
  switch statements before this epic started, violating the stated ordering constraint
  ("E12-T4 must land before E4-T1"). E12-T4 is being done now, retrofitting the Strategy/Factory
  registry onto the already-correct behavior as a pure refactor rather than redoing E4's logic.
  The user was told this directly when the gap was found, rather than it surfacing later in a
  review.
- **E12-T4 — DONE** (fork). Retrieval strategy registry extracted from `resolveProductRetrievalPlan`
  into `packages/ai/src/retrieval/retrieval.strategies.ts`, typed as a `{ [K in
ProductIntent['kind']]: RetrievalStrategy<...> }` record -- exhaustive at the object-literal
  level, verified concretely by temporarily adding a 7th intent kind and confirming `tsc` failed
  at the registry definition until reverted. Zero test edits, the critical guardrail. Committed
  `e68f1d7`.
- **E12-T2 — DONE.** `PrismaConversationRepository`, `PrismaMessageRepository`, `PrismaUnitOfWork`
  added under `apps/api/src/infrastructure/prisma/`; all three accept `PrismaClient |
Prisma.TransactionClient` so `PrismaUnitOfWork.run()` can construct transaction-scoped instances
  inside `$transaction`. `RedisConversationSnapshotStore` now implements the application-layer
  `ConversationSnapshotCache` port directly -- its own pre-existing adapter-local
  `ConversationSnapshotStore` interface (`redis.types.ts`, identical shape, no Symbol token) was
  deleted as redundant duplication rather than kept alongside the real port. `ConversationsModule`
  binds all four tokens; `ConversationsService`'s constructor now takes only the four ports, no
  `PrismaClient`/`RedisConversationSnapshotStore`/`@Optional() APP_CONFIG` (the last of which
  design-patterns.md SS3 explicitly said should already be gone and was dead code -- never read
  anywhere in the file -- so removed here). Every query/transaction shape is byte-for-byte the
  same as before, just moved behind the ports.
  - **Test impact (expected, not a logic change):** `conversations.service.test.ts` rewritten to
    mock the four ports directly instead of a hand-rolled Prisma-shaped fake -- substantially
    smaller and clearer, the exact payoff SS4 describes. `test/app.e2e-spec.ts` builds its own
    standalone Nest module for a full HTTP round-trip test and needed its provider wiring updated
    to bind the same four tokens (previously provided raw `PrismaClient`/
    `RedisConversationSnapshotStore`, which no longer match `ConversationsService`'s constructor --
    this surfaced as a hard process crash during Nest module initialization, not a clean DI error,
    until fixed).
  - **Live-verified** against the real running dev stack (Postgres + Redis via podman): created a
    conversation, sent a chat turn, confirmed persistence/retrieval/widget-groups all round-trip
    correctly through the new repository/unit-of-work layer.
  - Full gate green: `@bzk/api` (38 tests, including the fixed e2e spec), `@bzk/contracts`,
    `@bzk/web`, `@bzk/ai` unaffected.
- **Redis removed entirely (2026-07-26), following E5-T6.** Once Postgres became the
  unconditional authority for listing conversations, `ConversationSnapshotCache` (the port
  added above) had zero remaining read consumers anywhere -- pure write-only dead
  infrastructure. Per the user's explicit confirmation, `RedisConversationSnapshotStore`, the
  `ConversationSnapshotCache` port/token, the `ioredis` dependency, the Redis health probe
  (`HEALTH_REDIS_PROBE`), the `redis` readiness field, and the Redis compose service were all
  deleted -- not kept as a cache with no purpose. This means every Redis reference elsewhere in
  this document (SS1's target structure, SS2's allowed-imports matrix, SS3's DI worked example,
  SS5's non-transactional-side-effect note, SS7.7's Singleton anti-pattern example) is now a
  **historical/pedagogical example of a pattern or a mistake that was fixed**, not a
  description of code that currently exists. Left those passages unchanged rather than
  rewriting the lessons they teach -- the classes and files they name (`ioredis`,
  `RedisConversationSnapshotStore`, `redis.types.ts`) no longer exist in the repo.

---

## §11 Revised triage

E12 must precede E5/E7, and E2 must not wait for it. Revised from the backlog's five-day plan:

| Day | Work                                | Note                                                                                             |
| --- | ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| 1   | E0, E1, E11-T1/T2/T5                | unchanged — secrets, runnable clone, gates. Pattern-independent.                                 |
| 2   | **E2 in full**                      | the assignment itself. E2-T5 deletes the C3 hack; the structural prevention arrives with E12-T2. |
| 3   | E12-T1/T2/T3 + E3-T1/T2/T5          | ports land; streaming becomes real                                                               |
| 4   | E12-T4, E4-T1/T2/T3/T4, E7-T5/T6/T7 | strategies, then budget + category grounding, then the eval that can fail                        |
| 5   | E12-T5, E10 in full, E11            | the ADR and the README — the actually-graded deliverable                                         |

**Deferred, and stated in README §Known limitations:** E5-T1/T2/T6..T12 (E5-T3/T4/T5 stay — the
archive lie is a 15-minute honesty fix), E6 except T1/T2/T4, E7-T1/T2/T3, E9 entirely.

**The judgement call this forces, and it is worth stating plainly:** E12 spends ~12 hours on
structure that a reviewer sees only as _absence_ of bugs. Spending it means E5's persistence
correctness (fabricated timestamps, C8) and E7's real-database tests slip. That is the right
trade **only** because the repository port is what makes E7-T1 affordable later and because C3's
prevention is the strongest story in the README. If the deadline compresses further, cut
**E12-T4** first (the strategy registry is the most cosmetic of the four) and keep T1–T3.
