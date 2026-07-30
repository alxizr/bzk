# AGENTS.md

Setup and working notes for this repository, for whoever (or whatever) picks it up next. The
[README](./README.md) explains _what_ the project is and why it is built the way it is; this file
is about getting it running and not tripping over the things that already cost someone an hour.

---

## 1. Prerequisites

| Requirement      | Version    | Notes                                                                          |
| ---------------- | ---------- | ------------------------------------------------------------------------------ |
| Node             | >= 20      | Verified on 24.x. `package.json` sets `engines.node >= 20`.                    |
| npm              | 11.x       | Workspaces are npm-native; do not swap in pnpm/yarn, the lockfile is npm's.    |
| Podman or Docker | any recent | Needs the `compose` subcommand. Podman is tried first, Docker is the fallback. |
| OpenAI API key   | —          | Required for `/api/ai/chat` only. Everything else runs without one.            |

The catalog is the public [DummyJSON](https://dummyjson.com/products) API — no key, no account.

---

## 2. Setup from scratch

Run these in order from the repository root.

```bash
npm ci                                        # 1. install (strictly from the lockfile)
npm run db:setup                              # 2. start Postgres, migrate, generate the client
cp apps/api/.env.example apps/api/.env.local  # 3. API config
cp apps/web/.env.example apps/web/.env.local  # 4. web config
```

Then open `apps/api/.env.local` and replace the placeholder:

```
OPENAI_API_KEY=sk-your-key-here
```

Start everything:

```bash
npm run dev
```

| Service   | URL                                                 |
| --------- | --------------------------------------------------- |
| Web       | http://localhost:3000                               |
| API       | http://localhost:3001/api                           |
| Swagger   | http://localhost:3001/api/docs                      |
| Liveness  | http://localhost:3001/api/health                    |
| Readiness | http://localhost:3001/api/ready                     |
| Postgres  | `localhost:15432` (`postgres`/`postgres`, db `bzk`) |

Use `npm ci`, not `npm install`, for a first setup: `ci` installs exactly what the lockfile pins,
and `install` is free to drift versions inside their semver ranges.

### What `npm run db:setup` actually does

`scripts/db-setup.mjs`, in order: brings up the Postgres container from
`infra/compose/docker-compose.yml`, waits for its healthcheck, runs `prisma migrate deploy`, then
`prisma generate`. It is **idempotent** — safe to re-run any time, and re-running it is the fix for
most database problems (see §5).

The root `.env.example` is only a pointer; no process reads it. `AppConfigModule` loads
`.env.local` then `.env` relative to each app's own working directory, so the two files that matter
are `apps/api/.env.local` and `apps/web/.env.local`.

---

## 3. Confirm it worked

```bash
npm run typecheck    # 7 packages
npm run lint         # 6 packages
npm run build        # 7 packages
npm run test         # 325 tests, well under a minute
npm run format:check # must be clean
```

All five must pass on a clean checkout. The test suite makes **no real OpenAI or DummyJSON
calls** — every external boundary is faked — so it is fast, free, and safe to run in a loop.

`npm run test:e2e` runs Playwright against mocked API responses and needs the web dev server; it
starts one automatically if none is listening on port 3000.

---

## 4. Layout and conventions

```
apps/web        React 19 + Vite chat shell
apps/api        NestJS API
packages/ai     intent schemas, retrieval policy, OpenAI tool orchestration
packages/contracts  shared runtime contracts (Zod)
packages/db     Prisma schema + client wrapper
packages/ui     shared UI primitives
infra/compose   local Postgres
tests/e2e       Playwright smoke
```

- **Contracts are the boundary.** A shape crossing between web and API belongs in
  `packages/contracts` as a Zod schema, with the inferred type exported alongside it. Do not
  redeclare it on either side.
- **The model proposes, code decides.** The model emits a constrained `ProductIntent`; the
  retrieval policy in `packages/ai` chooses the endpoint and parameters. Never let model output
  reach an HTTP call unvalidated.
- **Ports and adapters in the API.** Services depend on port interfaces, not on Prisma. See
  [docs/architecture/design-patterns.md](./docs/architecture/design-patterns.md) — source comments
  cite that file by section number, so its numbering is load-bearing.
- **Prefer a structural fix to a prompt fix.** There is history here: the totalling bug survived two
  rounds of increasingly explicit prompt wording and was only actually fixed by moving the
  arithmetic into `packages/ai/src/orchestration/compute-total.ts`. If a rule can be enforced in
  code, enforce it in code.
- **Don't add infrastructure nobody asked for.** A Redis cache was added, then removed once Postgres
  became authoritative and it had no readers left. Queues, vector databases, and auth systems are
  out of scope unless something concretely requires them.

---

## 5. Gotchas that will cost you time

**`prisma` commands run from `packages/db` need an explicit `DATABASE_URL`.**
`prisma.config.ts` falls back to a placeholder so a cold clone can run `generate` with no env file.
That fallback makes any command needing a real connection fail with `P1001: Can't reach database
server at placeholder:5432`. Pass it inline:

```bash
cd packages/db
DATABASE_URL="postgresql://postgres:postgres@localhost:15432/bzk" npx prisma migrate deploy
```

**Every request 500s with a `PrismaClientKnownRequestError`.**
The Postgres container is gone. This happens for real — other tooling on the same machine can prune
containers out from under you. Symptom is a 500 on `GET /api/conversations` and an empty
conversation list in the UI. Fix:

```bash
npm run db:setup
```

The named volume survives container removal, so data is not lost, and the API's connection pool
reconnects on its own — no restart needed.

**Never run bare `npx vitest run` from inside a package directory.**
It picks up compiled `dist/**/*.test.js` alongside `src/**/*.test.ts` and double-counts, or worse,
runs stale compiled tests against fresh fixtures and reports failures that do not exist. The
package scripts scope correctly (`vitest run --passWithNoTests src`). Use:

```bash
npm run test --workspace @bzk/ai
```

If counts still look doubled, delete `dist` and re-run.

**`localStorage` cannot be spied on directly under jsdom.**
jsdom implements it as a Proxy whose `set` trap writes string keys into the store, so
`vi.spyOn(window.localStorage, 'setItem')` is silently swallowed as a stored entry named
`"setItem"` and the real method still runs. Spy on `Storage.prototype` instead. All production
access goes through `apps/web/src/lib/storage.ts`; nothing else should touch `window.localStorage`.

**`prisma migrate dev` refuses to run non-interactively when it detects data loss.**
Dropping a column is enough to trigger it. Hand-author the migration SQL under
`packages/db/prisma/migrations/<timestamp>_name/migration.sql` and apply with `prisma migrate
deploy`. To generate the SQL for a schema change without a database, `prisma migrate diff
--from-empty --to-schema prisma/schema.prisma --script` works (note: `--to-schema`, not
`--to-schema-datamodel`).

**`format:check` failing on dozens of untouched files means line endings, not formatting.**
`.gitattributes` pins the repository to LF, so a fresh clone is clean on any platform. If your
working tree predates that, run `npm run format` once.

**Tailwind v4 does not scan `packages/ui` automatically.**
Its content scanner walks out from `apps/web/src/styles/globals.css` and skips symlinked
`node_modules` entries, so a class used _only_ inside `@bzk/ui` never gets compiled — components
render with no CSS at all, which looks like they are missing rather than unstyled. An explicit
`@source "../../../../packages/ui/src";` directive in `globals.css` handles it. Add to that
directive if you introduce another shared UI package. jsdom applies no CSS, so no unit test can
catch this class of bug — only a real browser render.

---

## 6. Things not to do

- **Do not commit `.env.local`.** It holds a real API key. It is gitignored; keep it that way, and
  remember that `.gitignore` protects a git handover but not a zip of the folder.
- **Do not widen the AI chat request contract.** `limit`/`skip`/`select` were once forwarded from
  the request body and became a trivial denial-of-service lever (`limit=0` returns the whole
  catalog every turn). Retrieval parameters are fixed server-side on purpose.
- **Do not trust `x-session-id` as identity.** It is a client-generated UUID with no server-side
  proof of ownership — an accepted, documented gap for a local demo. See
  [ADR 0005](./docs/adr/0005-anonymous-sessions.md) before building anything on top of it.
- **Do not add a test that calls a real model.** Assertions on live model output are
  non-deterministic and spend real tokens on every run. Behavioural findings from live testing are
  recorded in `packages/ai/src/evals/live-findings.corpus.ts`, which asserts against the system
  prompt instead. Note the honest limit of that approach: it proves an instruction is still
  _present_, not that the model still _obeys_ it.
