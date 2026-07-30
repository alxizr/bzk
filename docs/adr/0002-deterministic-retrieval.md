# ADR 0002: Deterministic catalog retrieval

## Decision

Use DummyJSON's structured catalog endpoints for retrieval instead of RAG or external search.

## Why

- The dataset is structured and small.
- The assignment is about shopping discovery inside chat, not general search.
- Deterministic endpoint selection is easier to explain, test, and evaluate.

## Implications

- The AI layer will classify intent and choose from a small set of retrieval tools.
- Product data will be validated and rendered from structured API responses.
- Off-catalog queries will be declined or redirected.
