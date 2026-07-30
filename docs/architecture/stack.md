# Architecture stack

## Frontend

- React 19
- Vite
- Tailwind CSS
- local `@bzk/ui` primitives

The current shell uses React state plus `localStorage` for session recovery and theme selection. Zustand, TanStack Query, TanStack Router, and assistant-ui are installed in the workspace, but the shipped shell does not rely on them yet.

## Backend

- NestJS
- Prisma
- PostgreSQL
- `nestjs-pino` / `pino-http` for structured API logging
- Vercel AI SDK
- Zod

Postgres is the sole persistence store and the unconditional source of truth for conversation
listing. A Redis-backed conversation snapshot cache was part of the stack earlier in this
project but was removed 2026-07-26: once Postgres became authoritative, the cache had zero
remaining read consumers, so it was deleted rather than kept as write-only infrastructure.
Readiness
(`/api/ready`) live-probes the database on every request rather than only reporting whether
`DATABASE_URL` is configured.

## Cross-cutting

- Turbo repo workspace
- Vitest
- Playwright smoke and API e2e coverage
- Local observability logging and readiness signals
- OpenTelemetry
- Sentry
- Langfuse

## Notes

The current implementation stays deterministic and easy to verify. Keep the docs aligned with the code that actually ships, not the planned stack.
