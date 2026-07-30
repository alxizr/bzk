# ADR 0003: Monorepo layout

## Decision

Use a Turborepo monorepo with one NestJS API app, one React/Vite web app, and shared workspace packages for contracts, AI policy, UI primitives, shared helpers, and database access.

## Why

- It matches the desired production-grade structure.
- Shared contracts reduce drift between frontend and backend.
- It keeps the repository scalable without introducing microservice overhead.

## Implications

- The repo root owns orchestration and workspace tooling.
- App code stays thin and delegates shared concerns to packages.
- Future modules can be added without changing the top-level shape.
