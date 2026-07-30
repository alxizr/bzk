import {
  parseJsonEventStream,
  readUIMessageStream,
  uiMessageChunkSchema,
  type UIMessageChunk,
} from 'ai';
import type { ParseResult } from '@ai-sdk/provider-utils';

import type {
  Conversation,
  ConversationDetailResponse,
  ConversationListResponse,
  ConversationPreview,
  Message,
  ProductCategoriesResponse,
  ProductCategory,
} from '@bzk/contracts';

import type { ChatRequestMessage } from './api.types.js';

export function resolveApiBaseUrl(rawValue: string | undefined): string {
  const withoutTrailingSlash = (
    rawValue ?? 'http://localhost:3001/api'
  ).replace(/\/+$/, '');

  return withoutTrailingSlash.endsWith('/api')
    ? withoutTrailingSlash
    : `${withoutTrailingSlash}/api`;
}

const API_BASE_URL = resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export function conversationToPreview(
  conversation: Conversation,
): ConversationPreview {
  const { sessionId, ...preview } = conversation;
  void sessionId;
  return preview;
}

export function toChatRequestMessages(
  messages: Message[],
): ChatRequestMessage[] {
  return messages.map((message) => ({
    id: message.id,
    role: message.role,
    parts: [{ type: 'text', text: message.content }],
  }));
}

export async function createConversation(
  sessionId: string,
): Promise<Conversation> {
  return requestJson<Conversation>('/conversations', {
    method: 'POST',
    headers: sessionHeaders(sessionId),
  });
}

export async function listConversations(
  sessionId: string,
  includeArchived = false,
): Promise<ConversationPreview[]> {
  const path = includeArchived
    ? '/conversations?includeArchived=true'
    : '/conversations';
  const response = await requestJson<ConversationListResponse>(path, {
    headers: sessionHeaders(sessionId),
  });

  return response.conversations;
}

export async function getConversation(
  conversationId: string,
  sessionId: string,
): Promise<ConversationDetailResponse> {
  return requestJson<ConversationDetailResponse>(
    `/conversations/${conversationId}`,
    {
      headers: sessionHeaders(sessionId),
    },
  );
}

export async function renameConversation(
  conversationId: string,
  sessionId: string,
  title: string,
): Promise<Conversation> {
  return requestJson<Conversation>(`/conversations/${conversationId}/rename`, {
    method: 'POST',
    headers: sessionHeaders(sessionId),
    body: JSON.stringify({ title }),
  });
}

export async function archiveConversation(
  conversationId: string,
  sessionId: string,
): Promise<Conversation> {
  return requestJson<Conversation>(`/conversations/${conversationId}/archive`, {
    method: 'POST',
    headers: sessionHeaders(sessionId),
  });
}

// Bug found via live testing: the archive confirmation dialog's own copy
// promises the conversation "can be brought back any time", but no action
// anywhere ever set status back to 'active' -- 'Show archived' only
// affects list visibility, not the conversation's own status.
export async function unarchiveConversation(
  conversationId: string,
  sessionId: string,
): Promise<Conversation> {
  return requestJson<Conversation>(
    `/conversations/${conversationId}/unarchive`,
    {
      method: 'POST',
      headers: sessionHeaders(sessionId),
    },
  );
}

export async function deleteConversation(
  conversationId: string,
  sessionId: string,
): Promise<void> {
  await requestJson<void>(`/conversations/${conversationId}`, {
    method: 'DELETE',
    headers: sessionHeaders(sessionId),
  });
}

// Frontend redesign (docs/design/frontend-redesign-spec.md §3.5): the real,
// grounded DummyJSON category list, so empty-state starter prompts name
// categories that actually exist in the catalog instead of a hardcoded or
// guessed list. No session header -- the catalog isn't session-scoped.
export async function getProductCategories(): Promise<ProductCategory[]> {
  const response = await requestJson<ProductCategoriesResponse>(
    '/products/categories',
  );

  return response.categories;
}

export interface StreamingAssistantMessage {
  content: string;
  isStreamingWidget: boolean;
}

export async function sendChat(input: {
  conversationId: string;
  sessionId: string;
  messages: Message[];
  // Which retrieval strategy this turn uses (the composer's Keyword/
  // Semantic toggle) -- undefined means the server default ('keyword').
  onMessageUpdate?: (partial: StreamingAssistantMessage) => void;
}): Promise<ConversationDetailResponse> {
  const response = await fetch(`${API_BASE_URL}/ai/chat`, {
    method: 'POST',
    headers: {
      ...sessionHeaders(input.sessionId),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      conversationId: input.conversationId,
      sessionId: input.sessionId,
      messages: toChatRequestMessages(input.messages),
    }),
  });

  if (!response.ok) {
    throw await readResponseError(response);
  }

  const conversationId =
    response.headers.get('x-conversation-id') ?? input.conversationId;

  try {
    if (response.body) {
      await consumeChatStream(response.body, input.onMessageUpdate);
    }
  } catch (streamError) {
    // E3-T4 (finding C4, H14): the server's onEnd handler persists the
    // transcript regardless of whether this client's own read of the stream
    // succeeds -- ai.controller.ts's `consumeStream()` keeps the generation
    // (and the persistTranscript call it feeds) running even if the response
    // body errors out here, e.g. on a dropped connection. persistTranscript
    // is append-only (E5-T1): it never removes existing messages, so a
    // successful turn always ends with strictly more rows than
    // `input.messages.length` (the client's pre-reply count). Comparing the
    // reconciled message count against that tells us unambiguously whether
    // the server actually completed the turn. Attempt that reconciliation
    // instead of assuming the turn was lost; if reconciliation itself
    // fails, or shows the turn never completed, fall through to the
    // original stream error.
    try {
      const reconciled = await getConversation(conversationId, input.sessionId);
      if (reconciled.messages.length > input.messages.length) {
        return reconciled;
      }
    } catch {
      // Reconciliation was not possible (e.g. the server is unreachable) --
      // surface the original stream error below instead of this one.
    }

    throw streamError;
  }

  // This GET is not a redundant duplicate of the stream above: it is the
  // only source of the real, persisted message ids, the server-derived
  // conversation title/summary (deriveConversationTitle/
  // deriveConversationSummary), and the schema-validated product widget
  // attached to the assistant message. The streamed UIMessage chunks carry
  // plain text and raw tool output only -- rendering still has exactly one
  // source of truth (this response), the stream only drives the transient
  // "typing" UI via onMessageUpdate.
  const detail = await getConversation(conversationId, input.sessionId);

  // E5-T10 (finding H14): a stream can complete with no client-visible error
  // at all -- full, correct assistant text delivered -- while the server's
  // persistTranscript still failed inside onEnd (e.g. a DB outage). Live-
  // verified: killing Postgres mid-stream produced a clean HTTP 200 with
  // the complete response body, no read error, just a stream cut short
  // before its trailing [DONE]. Nothing in consumeChatStream's error path
  // above catches that, since nothing there actually threw. This is the
  // last point where we can still tell the difference: if persistence
  // truly succeeded, this GET has strictly more messages than
  // `input.messages.length` (append-only, same invariant as the
  // reconciliation check above). If it doesn't, the turn was never saved
  // despite looking successful, and the caller must not silently render
  // this stale detail as if nothing went wrong.
  if (detail.messages.length <= input.messages.length) {
    throw new Error('The response was not saved. Please try again.');
  }

  return detail;
}

async function consumeChatStream(
  body: ReadableStream<Uint8Array>,
  onMessageUpdate?: (partial: StreamingAssistantMessage) => void,
): Promise<void> {
  // The AI SDK's client helpers (useChat / DefaultChatTransport) are not used
  // here -- this app manages its own transcript/session state instead. This
  // mirrors DefaultChatTransport.processResponseStream's own approach to
  // consuming a UI message stream from a raw fetch response: parse the SSE
  // body against uiMessageChunkSchema, unwrap each ParseResult, then hand the
  // resulting UIMessageChunk stream to readUIMessageStream.
  const chunkStream = parseJsonEventStream({
    stream: body,
    schema: uiMessageChunkSchema,
  }).pipeThrough(
    new TransformStream<ParseResult<UIMessageChunk>, UIMessageChunk>({
      transform(chunk, controller) {
        if (!chunk.success) {
          throw chunk.error;
        }
        controller.enqueue(chunk.value);
      },
    }),
  );

  // E3-T4 (finding C4, H14): readUIMessageStream defaults to
  // terminateOnError: false (verified in node_modules/ai/dist/index.js) --
  // without this, a broken stream (dropped connection, malformed chunk) is
  // swallowed and the for-await loop below simply ends early as if the
  // stream had finished normally, with no way for sendChat's caller to tell
  // the difference. terminateOnError: true makes the loop actually throw,
  // which is what sendChat's stream-error reconciliation depends on.
  for await (const uiMessage of readUIMessageStream({
    stream: chunkStream,
    terminateOnError: true,
  })) {
    if (uiMessage.role !== 'assistant') {
      continue;
    }

    onMessageUpdate?.({
      content: extractUiMessageText(uiMessage.parts),
      isStreamingWidget: uiMessage.parts.some(
        (part) =>
          part.type === 'tool-route_product_request' &&
          part.state !== 'output-available',
      ),
    });
  }
}

function extractUiMessageText(
  parts: ReadonlyArray<{ type: string; text?: string }>,
): string {
  return parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text ?? '')
    .join('');
}

function sessionHeaders(sessionId: string): Record<string, string> {
  return {
    'x-session-id': sessionId,
  };
}

async function requestJson<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
  });

  if (!response.ok) {
    throw await readResponseError(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

async function readResponseError(response: Response): Promise<Error> {
  try {
    const payload = (await response.json()) as { message?: string };
    return new Error(payload.message ?? response.statusText);
  } catch {
    return new Error(response.statusText);
  }
}
