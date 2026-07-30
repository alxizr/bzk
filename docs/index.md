# Project docs

Docs barrel for the BZK shopping copilot monorepo. Start with the
[root README](../README.md) -- it covers setup, architecture, retrieval strategy, persistence,
evaluation, and known limitations. Everything here is supporting detail.

## Architecture

- [Stack overview](./architecture/stack.md) — what each dependency is for
- [Design patterns](./architecture/design-patterns.md) — the normative pattern set (ports &
  adapters, unit of work, repository, strategy). Source comments cite this file by section, so its
  section numbers are load-bearing.
- [Inspiration notes](./architecture/inspiration.md) — prior art the shape of this app borrows from

## Design

- [Frontend redesign spec](./design/frontend-redesign-spec.md) — the three-region shell, why product
  results live outside the chat bubble

## ADRs

- [0001 — Package-first scaffold](./adr/0001-package-first-scaffold.md)
- [0002 — Deterministic retrieval](./adr/0002-deterministic-retrieval.md)
- [0003 — Monorepo layout](./adr/0003-monorepo-layout.md)
- [0004 — Streaming transport](./adr/0004-streaming-transport.md)
- [0005 — Anonymous sessions](./adr/0005-anonymous-sessions.md)

## Changelog

- [CHANGELOG.md](../CHANGELOG.md)
