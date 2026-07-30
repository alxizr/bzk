# ADR 0001: Package-first scaffold

## Decision

Use existing packages and frameworks for the infrastructure concerns, and reserve custom code for the assignment-specific product discovery behavior.

## Why

- Reduces risk and implementation time.
- Keeps the architecture easier to defend.
- Matches the requirement to avoid building solved problems from scratch.

## Implications

- The scaffold is organized around reusable package boundaries.
- Domain code will live in explicit modules and shared contracts.
- Custom work stays small and focused.
