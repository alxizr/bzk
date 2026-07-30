import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Message } from '@bzk/contracts';

import {
  getProductCategories,
  listConversations,
  resolveApiBaseUrl,
  sendChat,
} from './api.js';

describe('resolveApiBaseUrl', () => {
  it('defaults to the local API with /api when unset', () => {
    expect(resolveApiBaseUrl(undefined)).toBe('http://localhost:3001/api');
  });

  it('keeps a value that already ends with /api', () => {
    expect(resolveApiBaseUrl('http://x:1/api')).toBe('http://x:1/api');
  });

  it('appends /api when the value omits it', () => {
    expect(resolveApiBaseUrl('http://x:1')).toBe('http://x:1/api');
  });
});

describe('listConversations (E5-T3/E5-T5)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('omits includeArchived by default', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ conversations: [] })));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await listConversations('session-1');

    const requestedUrl = fetchMock.mock.calls[0]?.[0] as string;
    expect(requestedUrl).not.toContain('includeArchived');
  });

  it('adds includeArchived=true when requested', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ conversations: [] })));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await listConversations('session-1', true);

    const requestedUrl = fetchMock.mock.calls[0]?.[0] as string;
    expect(requestedUrl).toContain('includeArchived=true');
  });
});

describe('getProductCategories (frontend redesign, StarterPrompts)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('unwraps the categories array from the response', async () => {
    const categories = [
      {
        slug: 'mens-shirts',
        name: 'Mens Shirts',
        url: 'https://dummyjson.com/products/category/mens-shirts',
      },
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ categories })));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await getProductCategories();

    expect(result).toEqual(categories);
    const requestedUrl = fetchMock.mock.calls[0]?.[0] as string;
    expect(requestedUrl).toContain('/products/categories');
  });
});

describe('sendChat stream-error reconciliation (E3-T4, findings C4/H14)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  function erroringChatResponse(): Response {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new Error('stream boom'));
      },
    });

    return new Response(body, {
      status: 200,
      headers: { 'x-conversation-id': 'conv-1' },
    });
  }

  function conversationDetailResponse(messageCount: number): Response {
    return new Response(
      JSON.stringify({
        conversation: {
          id: 'conv-1',
          sessionId: 'session-1',
          title: 'Conversation conv-1',
          summary: null,
          status: 'active',
          messageCount,
          lastMessageAt: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        messages: Array.from({ length: messageCount }, (_, index) => ({
          id: `msg-${index}`,
          conversationId: 'conv-1',
          role: index % 2 === 0 ? 'user' : 'assistant',
          content: `message ${index}`,
          widget: null,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        })),
      }),
      { status: 200 },
    );
  }

  const inputMessages: Message[] = [
    {
      id: 'm1',
      conversationId: 'conv-1',
      role: 'user',
      content: 'looking for a watch',
      widget: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  it('adopts the server state when it shows the turn persisted despite a stream read error', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(erroringChatResponse())
      .mockResolvedValueOnce(conversationDetailResponse(2));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await sendChat({
      conversationId: 'conv-1',
      sessionId: 'session-1',
      messages: inputMessages,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.messages).toHaveLength(2);
  });

  it('surfaces the original stream error when the server shows the turn never completed', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(erroringChatResponse())
      .mockResolvedValueOnce(conversationDetailResponse(0));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      sendChat({
        conversationId: 'conv-1',
        sessionId: 'session-1',
        messages: inputMessages,
      }),
    ).rejects.toThrow('stream boom');
  });

  it('surfaces the original stream error when reconciliation itself fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(erroringChatResponse())
      .mockRejectedValueOnce(new Error('network down'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      sendChat({
        conversationId: 'conv-1',
        sessionId: 'session-1',
        messages: inputMessages,
      }),
    ).rejects.toThrow('stream boom');
  });

  function successfulChatResponse(): Response {
    const encoder = new TextEncoder();
    const lines = [
      'data: {"type":"start"}\n\n',
      'data: {"type":"text-start","id":"text-1"}\n\n',
      'data: {"type":"text-delta","id":"text-1","delta":"Here are some watches"}\n\n',
      'data: {"type":"text-end","id":"text-1"}\n\n',
      'data: {"type":"finish"}\n\n',
      'data: [DONE]\n\n',
    ];
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        for (const line of lines) {
          controller.enqueue(encoder.encode(line));
        }
        controller.close();
      },
    });

    return new Response(body, {
      status: 200,
      headers: { 'x-conversation-id': 'conv-1' },
    });
  }

  it('throws when the stream completes cleanly but persistence never happened (E5-T10, finding H14)', async () => {
    // Live-verified against the real dev API: killing Postgres mid-stream
    // produces exactly this shape -- a fully successful-looking stream (no
    // client-side read error at all) whose post-stream GET shows the turn
    // was never actually persisted.
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(successfulChatResponse())
      .mockResolvedValueOnce(conversationDetailResponse(0));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(
      sendChat({
        conversationId: 'conv-1',
        sessionId: 'session-1',
        messages: inputMessages,
      }),
    ).rejects.toThrow('The response was not saved');
  });

  it('returns the detail normally when the stream completes and persistence is confirmed', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(successfulChatResponse())
      .mockResolvedValueOnce(conversationDetailResponse(2));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const result = await sendChat({
      conversationId: 'conv-1',
      sessionId: 'session-1',
      messages: inputMessages,
    });

    expect(result.messages).toHaveLength(2);
  });
});
