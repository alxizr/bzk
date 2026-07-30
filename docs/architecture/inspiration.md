# Inspiration and reusable patterns

## Vercel AI Chatbot

Useful patterns:

- chat-first UI layout
- streaming assistant responses
- persisted message history
- sidebar history / conversation switching
- clear loading, error, and empty states
- componentized message rendering

What we can borrow:

- the chat interaction model
- the way conversation state is separated from UI state
- message history persistence patterns
- product/widget style rendering inside the transcript

What we will not copy:

- Next.js-specific routing
- server actions
- Vercel Blob/file storage
- auth flows we do not need for this assignment

## OpenAI Responses starter app

Useful patterns:

- multi-turn response handling
- tool calling in a chat loop
- structured tool outputs
- visible tool status / annotations
- MCP integration pattern
- session-scoped conversation state

What we can borrow:

- a strict tool boundary between model and application
- explicit conversation/session handling
- tool-call visibility and logging
- a clean way to configure internal functions and connectors

What we will not copy:

- web search or file search as primary retrieval for this assignment
- Google integration
- vector store/file-search flows

## How this affects our scaffold

The scaffold should make room for:

- streaming chat UI
- persisted conversation and message state
- structured product widgets in chat
- a narrow retrieval/orchestration layer
- explicit observability and eval hooks
- local-first development with PostgreSQL (a Redis conversation-snapshot cache was tried and
  removed 2026-07-26 -- it never earned its keep once Postgres became the unconditional source
  of truth)
