# ADR 0004: Consume the UI message stream in the browser

## Decision

Consume the server's UI message stream in the web client, rendering assistant text
incrementally, instead of dropping streaming and returning a plain JSON response.

## Why

- The API already emits a correct UI message stream (`toUIMessageStream` +
  `pipeUIMessageStreamToResponse`) — the server side of this works today.
- The only thing broken is the client: `sendChat` calls `await response.text()`, discarding
  every token, then re-fetches the full transcript over a second HTTP round-trip
  (`apps/web/src/lib/api.ts`). The user currently pays the full generation latency and sees
  nothing until it completes — strictly worse than a plain, non-streaming request.
- Deleting the streaming stack would mean removing working, correct server infrastructure to
  paper over a client bug, and would make the UI permanently block for the full response time
  on every turn.

## Rejected alternative

Drop to a plain JSON response: have `/api/ai/chat` await the full generation server-side and
return one JSON body; delete `pipeUIMessageStreamToResponse`/`toUIMessageStream` and the
client's stream-consumption path entirely.

**Rejected because:** it is simpler in the short term, but it throws away server-side work that
already functions correctly, and it makes the "Streaming response" badge in the UI permanently
false rather than fixing what it claims. A shopping copilot answering with paragraphs of product
descriptions benefits materially from incremental rendering; discarding that for implementation
convenience is the wrong trade for this assignment.

## Implications

- `apps/web/src/lib/api.ts`: `sendChat` is rewritten around `readUIMessageStream` instead of
  `response.text()` (E3-T2).
- The transcript re-fetch after the stream completes is removed or reduced to error-path
  reconciliation only (E3-T4), since the client now receives the real content as it streams.
- The tool-call phase becomes visible as an in-flight UI state before the widget arrives
  (E3-T3).
- The `Streaming response` badge is driven by real stream state (E3-T5).
- Mid-stream failure (disconnect, server error) needs explicit handling so a partial response
  is not silently lost (E3-T6).
