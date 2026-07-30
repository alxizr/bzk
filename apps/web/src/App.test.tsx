/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import type {
  Conversation,
  ConversationPreview,
  Message,
} from '@bzk/contracts';

import App from './App.js';

const fetchMock = vi.fn(
  async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();
    const parsedUrl = new URL(url);
    const pathname = parsedUrl.pathname;
    const method = init?.method ?? 'GET';

    if (pathname.endsWith('/conversations') && method === 'GET') {
      const includeArchived =
        parsedUrl.searchParams.get('includeArchived') === 'true';
      const visibleConversations = includeArchived
        ? backendState.conversations
        : backendState.conversations.filter(
            (conversation) => conversation.status !== 'archived',
          );

      return jsonResponse({
        conversations: visibleConversations.map(toConversationPreview),
      });
    }

    if (pathname.endsWith('/conversations') && method === 'POST') {
      const conversationNumber = backendState.nextConversationNumber++;
      const conversation = createConversation(
        `conversation-${conversationNumber}`,
        conversationTitle(conversationNumber),
      );

      backendState.conversations = [
        conversation,
        ...backendState.conversations,
      ];
      backendState.messagesByConversationId[conversation.id] = [];

      return jsonResponse(conversation, 201);
    }

    if (pathname.endsWith('/ai/chat') && method === 'POST') {
      const body = (init?.body ? JSON.parse(String(init.body)) : {}) as {
        conversationId?: string;
        messages?: Array<{ parts?: Array<{ text?: string }> }>;
      };
      const conversationId = body.conversationId ?? '';
      const conversation = backendState.conversations.find(
        (item) => item.id === conversationId,
      );

      if (!conversation) {
        return jsonResponse({ message: 'Conversation not found' }, 404);
      }

      const userMessageText =
        body.messages?.at(-1)?.parts?.at(0)?.text ?? 'Show me product options';
      const timestamp = new Date().toISOString();
      const userMessage = createMessage(
        conversationId,
        'user',
        userMessageText,
      );
      const assistantMessage = createAssistantMessage(
        conversationId,
        `Here are some options for ${userMessageText}`,
        timestamp,
      );

      const nextMessages = [
        ...(backendState.messagesByConversationId[conversationId] ?? []),
        userMessage,
        assistantMessage,
      ];
      backendState.messagesByConversationId[conversationId] = nextMessages;

      backendState.conversations = backendState.conversations.map((item) =>
        item.id === conversationId
          ? {
              ...item,
              messageCount: nextMessages.length,
              lastMessageAt: timestamp,
              updatedAt: timestamp,
              summary: `Discussing ${userMessageText}`,
            }
          : item,
      );

      if (backendState.useControlledStream) {
        const streamBody = new ReadableStream<Uint8Array>({
          start(controller) {
            capturedStreamController = controller;
          },
        });

        return new Response(streamBody, {
          status: 200,
          headers: {
            'x-conversation-id': conversationId,
            'x-session-id': 'session-1',
            'Content-Type': 'text/event-stream',
          },
        });
      }

      return new Response('', {
        status: 200,
        headers: {
          'x-conversation-id': conversationId,
          'x-session-id': 'session-1',
          'Content-Type': 'text/plain',
        },
      });
    }

    const conversationMatch = pathname.match(
      /\/conversations\/([^/]+)(?:\/(rename|archive))?$/,
    );
    if (conversationMatch) {
      const conversationId = conversationMatch[1] ?? '';
      const action = conversationMatch[2] ?? null;
      const conversation = backendState.conversations.find(
        (item) => item.id === conversationId,
      );

      if (!conversation) {
        return jsonResponse({ message: 'Conversation not found' }, 404);
      }

      if (!action && method === 'GET') {
        return jsonResponse({
          conversation,
          messages: backendState.messagesByConversationId[conversationId] ?? [],
        });
      }

      if (action === 'rename' && method === 'POST') {
        const body = (init?.body ? JSON.parse(String(init.body)) : {}) as {
          title?: string;
        };
        const updatedConversation: Conversation = {
          ...conversation,
          title: body.title?.trim() || conversation.title,
          updatedAt: new Date().toISOString(),
        };

        backendState.conversations = backendState.conversations.map((item) =>
          item.id === conversationId ? updatedConversation : item,
        );

        return jsonResponse(updatedConversation);
      }

      if (action === 'archive' && method === 'POST') {
        const updatedConversation: Conversation = {
          ...conversation,
          status: 'archived',
          updatedAt: new Date().toISOString(),
        };

        backendState.conversations = backendState.conversations.map((item) =>
          item.id === conversationId ? updatedConversation : item,
        );

        return jsonResponse(updatedConversation);
      }

      if (!action && method === 'DELETE') {
        backendState.conversations = backendState.conversations.filter(
          (item) => item.id !== conversationId,
        );
        delete backendState.messagesByConversationId[conversationId];
        return jsonResponse(undefined, 204);
      }
    }

    throw new Error(`Unhandled request: ${method} ${pathname}`);
  },
);

beforeEach(() => {
  backendState = createBackendState();
  capturedStreamController = null;
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockReturnValue({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  );
  Object.defineProperty(Element.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  // E3-T5: without an explicit RTL cleanup(), React never gets to unmount the
  // previous test's tree (including Radix portals appended straight to
  // document.body, e.g. the mobile sidebar Sheet) before the raw innerHTML
  // wipe below rips their DOM out from under them. That leaves dangling
  // effects that can later throw ("node to be removed is not a child of this
  // node") during an unrelated, later test. cleanup() lets React tear down
  // properly first.
  cleanup();
  document.body.innerHTML = '';
  document.body.removeAttribute('style');
  document.body.removeAttribute('data-scroll-locked');
  document.documentElement.classList.remove('light', 'dark');
  localStorage.clear();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  vi.unstubAllGlobals();
});

describe('App shell bootstrap', () => {
  it('boots out of the loading state and leaves an empty starter shell when none exist', async () => {
    render(<App />);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain(
        'Loading conversations...',
      ),
    );

    expect(document.body.textContent).toContain(
      'Ready to start a conversation.',
    );
    expect(document.body.textContent).toContain('No conversations yet.');
    expect(document.body.textContent).toContain('Message composer');
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/conversations'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('renders an existing conversation without staying stuck in bootstrap', async () => {
    backendState = createBackendState([
      createConversation('conversation-1', 'Design review'),
    ]);

    render(<App />);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain(
        'Loading conversations...',
      ),
    );

    await waitFor(() =>
      expect(document.body.textContent).toContain('Design review'),
    );
  });

  it('hides an archived conversation by default and reveals it via Show archived (E5-T3/E5-T5)', async () => {
    const conversation = createConversation('conversation-1', 'Old thread');
    backendState = createBackendState([conversation]);
    backendState.conversations = backendState.conversations.map((item) =>
      item.id === conversation.id
        ? { ...item, status: 'archived' as const }
        : item,
    );

    render(<App />);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain(
        'Loading conversations...',
      ),
    );

    // Archived by default -- must not show up in the sidebar list.
    expect(document.body.textContent).not.toContain('Old thread');

    const user = userEvent.setup();
    await user.click(getButtonByText('Show archived') as HTMLButtonElement);

    await waitFor(() =>
      expect(document.body.textContent).toContain('Old thread'),
    );

    await user.click(getButtonByText('Hide archived') as HTMLButtonElement);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain('Old thread'),
    );
  });

  it('switches themes through the theme toggle', async () => {
    render(<App />);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain(
        'Loading conversations...',
      ),
    );

    const user = userEvent.setup();
    const darkButton = getButtonByText('Dark');
    expect(darkButton).toBeDefined();

    await user.click(darkButton as HTMLButtonElement);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('opens the mobile sidebar and marks the active conversation in the list', async () => {
    render(<App />);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain(
        'Loading conversations...',
      ),
    );

    const user = userEvent.setup();

    await user.click(getButtonByText('New') as HTMLButtonElement);

    await waitFor(() =>
      expect(document.body.textContent).toContain('New conversation'),
    );

    await user.click(getButtonByText('Conversations') as HTMLButtonElement);

    await waitFor(() =>
      expect(document.querySelector('[role="dialog"]')).toBeTruthy(),
    );
    const sheet = document.querySelector('[role="dialog"]') as HTMLElement;

    const selectedConversation = sheet.querySelector(
      'button[aria-current="page"]',
    ) as HTMLButtonElement | null;

    expect(selectedConversation).toBeTruthy();
    expect(selectedConversation?.textContent).toContain('New conversation');
  });

  it('renders assistant messages and product results for an existing conversation', async () => {
    const conversation = createConversation('conversation-1', 'Support review');
    const timestamp = new Date().toISOString();

    backendState = createBackendState([conversation]);
    backendState.messagesByConversationId[conversation.id] = [
      {
        id: 'message-1',
        conversationId: conversation.id,
        role: 'user',
        content: 'show me headphones',
        widget: null,
        createdAt: timestamp,
        updatedAt: timestamp,
      },
      {
        id: 'message-2',
        conversationId: conversation.id,
        role: 'assistant',
        content: 'Here are some options for show me headphones',
        widget: createProductWidget(),
        createdAt: timestamp,
        updatedAt: timestamp,
      },
    ];
    backendState.conversations = backendState.conversations.map((item) =>
      item.id === conversation.id
        ? {
            ...item,
            messageCount: 2,
            lastMessageAt: timestamp,
            updatedAt: timestamp,
            summary: 'Discussing show me headphones',
          }
        : item,
    );

    render(<App />);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain(
        'Loading conversations...',
      ),
    );
    await waitFor(() =>
      expect(document.body.textContent).toContain('Support review'),
    );

    expect(document.body.textContent).toContain(
      'Here are some options for show me headphones',
    );
    expect(document.body.textContent).toContain('Bluetooth Headphones');
    // Frontend redesign: product results now render in the dedicated
    // ProductStage panel (its own "N product(s)" badge per group), not as a
    // "Product results" badge inside the chat bubble -- ChatRail no longer
    // renders message.widget at all (see chat-rail.tsx's own doc comment).
    expect(document.body.textContent).toContain('1 product');
  });

  it('shows the streaming badge only while content is actually streaming (E3-T5, finding C4)', async () => {
    const conversation = createConversation(
      'conversation-1',
      'New conversation',
    );
    backendState = createBackendState([conversation]);
    backendState.useControlledStream = true;

    render(<App />);

    await waitFor(() =>
      expect(document.body.textContent).not.toContain(
        'Loading conversations...',
      ),
    );
    await waitFor(() =>
      expect(document.body.textContent).toContain('New conversation'),
    );

    const user = userEvent.setup();
    const textarea = document.querySelector(
      '#message-composer',
    ) as HTMLTextAreaElement;
    await user.type(textarea, 'looking for headphones');
    await user.click(getButtonByText('Send') as HTMLButtonElement);

    await waitFor(() => expect(capturedStreamController).not.toBeNull());
    const streamController = capturedStreamController;
    if (!streamController) {
      throw new Error('Expected the /ai/chat stream to have been captured.');
    }

    // Nothing has streamed yet -- the badge must not claim streaming is happening.
    expect(document.body.textContent).not.toContain('Streaming response');

    const encoder = new TextEncoder();
    streamController.enqueue(encoder.encode('data: {"type":"start"}\n\n'));
    streamController.enqueue(
      encoder.encode('data: {"type":"text-start","id":"text-1"}\n\n'),
    );
    streamController.enqueue(
      encoder.encode(
        'data: {"type":"text-delta","id":"text-1","delta":"Here are some options"}\n\n',
      ),
    );

    await waitFor(() =>
      expect(document.body.textContent).toContain('Streaming response'),
    );

    streamController.enqueue(
      encoder.encode('data: {"type":"text-end","id":"text-1"}\n\n'),
    );
    streamController.enqueue(encoder.encode('data: {"type":"finish"}\n\n'));
    streamController.enqueue(encoder.encode('data: [DONE]\n\n'));
    streamController.close();

    await waitFor(() =>
      expect(document.body.textContent).not.toContain('Streaming response'),
    );
    expect(document.body.textContent).toContain('Here are some options');
  });
});

function createBackendState(seedConversations: Conversation[] = []) {
  return {
    conversations: seedConversations,
    messagesByConversationId: Object.fromEntries(
      seedConversations.map((conversation) => [
        conversation.id,
        [] as Message[],
      ]),
    ) as Record<string, Message[]>,
    nextConversationNumber: seedConversations.length + 1,
    nextMessageNumber: 1,
  };
}

function createConversation(id: string, title: string): Conversation {
  const now = new Date().toISOString();
  return {
    id,
    sessionId: 'session-1',
    title,
    summary: null,
    status: 'active',
    messageCount: 0,
    lastMessageAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

function createMessage(
  conversationId: string,
  role: Extract<Message['role'], 'user' | 'assistant'>,
  content: string,
  widget: Message['widget'] = null,
  timestamp = new Date().toISOString(),
): Message {
  return {
    id: `message-${backendState.nextMessageNumber++}`,
    conversationId,
    role,
    content,
    widget,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function createAssistantMessage(
  conversationId: string,
  content: string,
  timestamp: string,
): Message {
  return createMessage(
    conversationId,
    'assistant',
    content,
    createProductWidget(),
    timestamp,
  );
}

function createProductWidget() {
  return {
    kind: 'product-results' as const,
    title: 'Recommended products',
    groups: [
      {
        query: 'show me headphones',
        products: [
          {
            id: 1,
            title: 'Bluetooth Headphones',
            description: 'Noise-cancelling over-ear headphones.',
            category: 'audio',
            price: 199.99,
            thumbnail: 'https://dummyjson.com/image/i/products/1/thumbnail.jpg',
            brand: 'Bose',
            rating: 4.8,
          },
        ],
      },
    ],
  };
}

function toConversationPreview(
  conversation: Conversation,
): ConversationPreview {
  const { sessionId: _sessionId, ...preview } = conversation;
  void _sessionId;
  return preview;
}

function conversationTitle(number: number): string {
  return number === 1 ? 'New conversation' : `Conversation ${number}`;
}

function jsonResponse(body: unknown, status = 200): Response {
  const init: ResponseInit = { status };
  if (body !== undefined) {
    init.headers = { 'Content-Type': 'application/json' };
  }

  return new Response(body === undefined ? null : JSON.stringify(body), init);
}

function getButtonByText(text: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll('button')).find(
    (button) => button.textContent?.trim() === text,
  ) as HTMLButtonElement | undefined;
}

let backendState: ReturnType<typeof createBackendState> & {
  useControlledStream?: boolean;
};
let capturedStreamController: ReadableStreamDefaultController<Uint8Array> | null =
  null;
