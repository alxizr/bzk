import { expect, test, type Page, type Route } from '@playwright/test';
import type {
  Conversation,
  Message,
  MessageWidget,
  ProductCard,
} from '@bzk/contracts';

const apiRequestPattern =
  /\/(?:api\/)?(?:conversations(?:\/.*)?|ai\/chat|products\/categories)$/;
const conversationId = 'conversation-1';
const userPrompt = 'I need a new watch';
const assistantReply = 'Here are some watch recommendations.';
const timestamps = {
  conversationCreatedAt: '2026-07-25T12:00:00.000Z',
  userMessageAt: '2026-07-25T12:00:05.000Z',
  assistantMessageAt: '2026-07-25T12:00:06.000Z',
};

test('web chat smoke path creates a conversation and renders product cards for a watch request', async ({
  page,
}) => {
  const backend = createMockBackend();
  await backend.install(page);

  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'BZK Shopping Copilot' }),
  ).toBeVisible();
  await expect(page.getByText('Ready to start a conversation.')).toBeVisible();
  await expect(page.getByText('No conversations yet.')).toBeVisible();

  await page.getByRole('button', { name: 'New', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'New conversation' }),
  ).toBeVisible();

  const composer = page.getByRole('textbox');
  await composer.fill(userPrompt);
  await expect(composer).toHaveValue(userPrompt);

  await page.getByRole('button', { name: 'Send' }).click();

  await expect(page.getByText(userPrompt, { exact: true })).toBeVisible();
  await expect(page.getByText(assistantReply, { exact: true })).toBeVisible();
  // Frontend redesign: product results render in the dedicated ProductStage
  // panel (its own "N product(s)" badge per group), not inline in the chat
  // bubble -- ChatRail no longer renders message.widget at all.
  await expect(page.getByText('2 products', { exact: true })).toBeVisible();
  await expect(
    page.getByText('Classic Analog Watch', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText('Sport Chronograph', { exact: true }),
  ).toBeVisible();
  await expect(page.getByText('2 messages', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue('');
});

test('web chat smoke path opens the mobile sidebar sheet and switches conversations', async ({
  page,
}) => {
  const backend = createMockBackend([
    createConversation('conversation-1', 'Weekend planning'),
    createConversation('conversation-2', 'Compare headphones'),
  ]);
  await backend.install(page);
  await page.setViewportSize({ width: 390, height: 844 });

  await page.goto('/');

  await expect(
    page.getByRole('heading', { name: 'Weekend planning' }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Conversations' }).click();

  const sheet = page.getByRole('dialog', { name: 'Conversations' });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('button[aria-current="page"]')).toContainText(
    'Weekend planning',
  );

  await sheet
    .getByRole('button', { name: 'Compare headphones 0 messages active' })
    .click();

  await expect(
    page.getByRole('heading', { name: 'Compare headphones' }),
  ).toBeVisible();
  await expect(page.getByRole('status')).toContainText(
    'Conversation Compare headphones is active.',
  );
});

test('web chat smoke path renames the active conversation from the action menu', async ({
  page,
}) => {
  const backend = createMockBackend([
    createConversation('conversation-1', 'Rename me'),
  ]);
  await backend.install(page);

  await page.goto('/');

  await expect(page.locator('button[aria-current="page"]')).toContainText(
    'Rename me',
  );
  // exact: true -- without it this also matches the conversation card's own
  // select button, whose accessible name is "Rename me 0 messages active"
  // (the conversation in this test is deliberately titled "Rename me").
  await page.getByRole('button', { name: 'Rename', exact: true }).click();
  await expect(
    page.getByRole('dialog', { name: 'Rename conversation' }),
  ).toBeVisible();

  const dialog = page.getByRole('dialog', { name: 'Rename conversation' });
  await expect(dialog).toBeVisible();

  const titleInput = page.locator('#conversation-title');
  await expect(titleInput).toHaveValue('Rename me');
  await titleInput.fill('Renamed thread');
  await dialog.getByRole('button', { name: 'Save changes' }).click();

  await expect(
    page.getByRole('heading', { name: 'Renamed thread' }),
  ).toBeVisible();
  await expect(page.locator('button[aria-current="page"]')).toContainText(
    'Renamed thread',
  );
});

test('web chat smoke path confirms delete via alert dialog', async ({
  page,
}) => {
  const backend = createMockBackend([
    createConversation('conversation-1', 'Delete me'),
  ]);
  await backend.install(page);

  await page.goto('/');

  await expect(page.locator('button[aria-current="page"]')).toContainText(
    'Delete me',
  );
  // exact: true -- see the "Rename" locator above for why (this conversation
  // is titled "Delete me", so the card's own select button's accessible
  // name also contains "Delete").
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(
    page.getByRole('alertdialog', { name: 'Delete conversation' }),
  ).toBeVisible();

  const alertDialog = page.getByRole('alertdialog', {
    name: 'Delete conversation',
  });
  await expect(alertDialog).toBeVisible();
  await expect(alertDialog).toContainText('This will permanently remove');
  await expect(alertDialog).toContainText('Delete me');
  await expect(alertDialog).toContainText('This cannot be undone.');

  await alertDialog.getByRole('button', { name: 'Delete thread' }).click();

  await expect(
    page.getByRole('heading', { name: 'New conversation' }),
  ).toBeVisible();
  await expect(page.getByText('Delete me', { exact: true })).toHaveCount(0);
});

function createMockBackend(seedConversations: Conversation[] = []) {
  const state: {
    sessionId: string | null;
    conversations: Conversation[];
    messagesByConversationId: Record<string, Message[]>;
    nextConversationNumber: number;
  } = {
    sessionId: null,
    conversations: seedConversations,
    messagesByConversationId: Object.fromEntries(
      seedConversations.map((conversation) => [
        conversation.id,
        [] as Message[],
      ]),
    ),
    nextConversationNumber: seedConversations.length + 1,
  };

  return {
    async install(page: Page): Promise<void> {
      await page.route(apiRequestPattern, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const normalizedPath = normalizeApiPath(url.pathname);

        if (request.method() === 'OPTIONS') {
          await route.fulfill({
            status: 204,
            headers: preflightHeaders(),
            body: '',
          });
          return;
        }

        if (
          normalizedPath === '/products/categories' &&
          request.method() === 'GET'
        ) {
          await route.fulfill(jsonResponse({ categories: [] }));
          return;
        }

        if (normalizedPath === '/conversations' && request.method() === 'GET') {
          const sessionId = readSessionId(request);
          state.sessionId ??= sessionId;

          await route.fulfill(
            jsonResponse({
              conversations: state.conversations.map(toConversationPreview),
            }),
          );
          return;
        }

        if (
          normalizedPath === '/conversations' &&
          request.method() === 'POST'
        ) {
          const sessionId = readSessionId(request);
          state.sessionId ??= sessionId;

          const conversation = createConversation(
            `conversation-${state.nextConversationNumber++}`,
            'New conversation',
            sessionId,
          );
          state.conversations = [conversation, ...state.conversations];
          state.messagesByConversationId[conversation.id] = [];

          await route.fulfill(jsonResponse(conversation));
          return;
        }

        const detailMatch = normalizedPath.match(/^\/conversations\/([^/]+)$/);
        if (detailMatch && request.method() === 'GET') {
          const requestedConversationId = detailMatch[1];

          if (!requestedConversationId) {
            await route.fulfill(
              jsonResponse({ message: 'Conversation not found.' }, 404),
            );
            return;
          }

          const sessionId = readSessionId(request);
          state.sessionId ??= sessionId;

          const conversation = state.conversations.find(
            (item) => item.id === requestedConversationId,
          );

          if (!conversation) {
            await route.fulfill(
              jsonResponse({ message: 'Conversation not found.' }, 404),
            );
            return;
          }

          await route.fulfill(
            jsonResponse({
              conversation,
              messages:
                state.messagesByConversationId[requestedConversationId] ?? [],
            }),
          );
          return;
        }

        const renameMatch = normalizedPath.match(
          /^\/conversations\/([^/]+)\/rename$/,
        );
        if (renameMatch && request.method() === 'POST') {
          const requestedConversationId = renameMatch[1];

          if (!requestedConversationId) {
            await route.fulfill(
              jsonResponse({ message: 'Conversation not found.' }, 404),
            );
            return;
          }

          const sessionId = readSessionId(request);
          state.sessionId ??= sessionId;

          const body = request.postDataJSON() as { title?: string };
          const conversation = ensureConversation(
            state,
            requestedConversationId,
            sessionId,
          );
          const updatedConversation = {
            ...conversation,
            title: body.title?.trim() || conversation.title,
            updatedAt: timestamps.assistantMessageAt,
          };

          state.conversations = state.conversations.map((item) =>
            item.id === requestedConversationId ? updatedConversation : item,
          );

          await route.fulfill(jsonResponse(updatedConversation));
          return;
        }

        const archiveMatch = normalizedPath.match(
          /^\/conversations\/([^/]+)\/archive$/,
        );
        if (archiveMatch && request.method() === 'POST') {
          const requestedConversationId = archiveMatch[1];

          if (!requestedConversationId) {
            await route.fulfill(
              jsonResponse({ message: 'Conversation not found.' }, 404),
            );
            return;
          }

          const sessionId = readSessionId(request);
          state.sessionId ??= sessionId;

          const conversation = ensureConversation(
            state,
            requestedConversationId,
            sessionId,
          );
          const updatedConversation = {
            ...conversation,
            status: 'archived' as const,
            updatedAt: timestamps.assistantMessageAt,
          };

          state.conversations = state.conversations.map((item) =>
            item.id === requestedConversationId ? updatedConversation : item,
          );

          await route.fulfill(jsonResponse(updatedConversation));
          return;
        }

        const deleteMatch = normalizedPath.match(/^\/conversations\/([^/]+)$/);
        if (deleteMatch && request.method() === 'DELETE') {
          const requestedConversationId = deleteMatch[1];

          if (!requestedConversationId) {
            await route.fulfill(
              jsonResponse({ message: 'Conversation not found.' }, 404),
            );
            return;
          }

          const sessionId = readSessionId(request);
          state.sessionId ??= sessionId;

          state.conversations = state.conversations.filter(
            (conversation) => conversation.id !== requestedConversationId,
          );
          delete state.messagesByConversationId[requestedConversationId];

          await route.fulfill({
            status: 204,
            headers: corsHeaders(),
            body: '',
          });
          return;
        }

        if (normalizedPath === '/ai/chat' && request.method() === 'POST') {
          const sessionId = readSessionId(request);
          state.sessionId ??= sessionId;

          const body = request.postDataJSON() as {
            conversationId: string;
            sessionId: string;
            messages: Array<{
              id: string;
              role: 'system' | 'user' | 'assistant' | 'tool';
              parts: Array<{
                type: 'text';
                text: string;
              }>;
            }>;
          };
          expect(body.conversationId).toBe(conversationId);
          expect(body.sessionId).toBe(state.sessionId);
          expect(body.messages).toHaveLength(1);
          expect(body.messages[0]?.role).toBe('user');
          expect(body.messages[0]?.parts[0]?.text).toBe(userPrompt);

          const conversation = ensureConversation(
            state,
            body.conversationId,
            sessionId,
          );
          state.messagesByConversationId[conversation.id] = createChatMessages(
            conversation.id,
            body.messages[0]?.id ?? 'user-message-1',
          );
          state.conversations = state.conversations.map((item) =>
            item.id === conversation.id
              ? {
                  ...conversation,
                  messageCount:
                    state.messagesByConversationId[conversation.id].length,
                  lastMessageAt: timestamps.assistantMessageAt,
                  summary: 'Suggested watch picks.',
                  updatedAt: timestamps.assistantMessageAt,
                }
              : item,
          );

          await route.fulfill({
            status: 200,
            headers: {
              ...corsHeaders(),
              'Content-Type': 'text/plain; charset=utf-8',
              'Access-Control-Expose-Headers': 'x-conversation-id',
              'x-conversation-id': conversation.id,
            },
            body: 'ok',
          });
          return;
        }

        throw new Error(
          `Unhandled mock request: ${request.method()} ${request.url()}`,
        );
      });
    },
  };
}

function ensureConversation(
  state: {
    sessionId: string | null;
    conversations: Conversation[];
    messagesByConversationId: Record<string, Message[]>;
    nextConversationNumber: number;
  },
  requestedConversationId: string,
  sessionId: string,
): Conversation {
  const existingConversation = state.conversations.find(
    (conversation) => conversation.id === requestedConversationId,
  );

  if (existingConversation) {
    return existingConversation;
  }

  const createdConversation = createConversation(
    requestedConversationId,
    'New conversation',
    sessionId,
  );
  state.conversations = [createdConversation, ...state.conversations];
  state.messagesByConversationId[createdConversation.id] = [];
  return createdConversation;
}

function createChatMessages(
  conversationIdValue: string,
  userMessageId: string,
): Message[] {
  return [
    {
      id: userMessageId,
      conversationId: conversationIdValue,
      role: 'user',
      content: userPrompt,
      widget: null,
      createdAt: timestamps.userMessageAt,
      updatedAt: timestamps.userMessageAt,
    },
    {
      id: 'assistant-message-1',
      conversationId: conversationIdValue,
      role: 'assistant',
      content: assistantReply,
      widget: buildProductResultsWidget(userPrompt),
      createdAt: timestamps.assistantMessageAt,
      updatedAt: timestamps.assistantMessageAt,
    },
  ];
}

function buildProductResultsWidget(query: string): MessageWidget {
  return {
    kind: 'product-results',
    title: 'Suggested watch picks',
    groups: [
      {
        query,
        products: [
          createProductCard(
            'Classic Analog Watch',
            'A clean everyday watch with a stainless steel case.',
            129.99,
            'Northstar',
          ),
          createProductCard(
            'Sport Chronograph',
            'A durable chronograph for workouts and weekends.',
            189.5,
            'Summit',
          ),
        ],
      },
    ],
  };
}

function createProductCard(
  title: string,
  description: string,
  price: number,
  brand: string,
): ProductCard {
  return {
    id: title === 'Classic Analog Watch' ? 101 : 102,
    title,
    description,
    category: 'audio',
    price,
    thumbnail: makeThumbnailDataUri(title),
    brand,
    rating: 4.7,
  };
}

function makeThumbnailDataUri(label: string): string {
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">',
    '<rect width="400" height="300" fill="#e5e7eb"/>',
    '<text x="200" y="155" text-anchor="middle" dominant-baseline="middle" fill="#111827" font-family="Arial, sans-serif" font-size="28">',
    label,
    '</text>',
    '</svg>',
  ].join('');

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function createConversation(
  id: string,
  title: string,
  sessionId = 'session-1',
): Conversation {
  return {
    id,
    sessionId,
    title,
    summary: null,
    status: 'active',
    messageCount: 0,
    lastMessageAt: null,
    createdAt: timestamps.conversationCreatedAt,
    updatedAt: timestamps.conversationCreatedAt,
  };
}

function toConversationPreview(conversation: Conversation) {
  const { sessionId, ...preview } = conversation;
  void sessionId;
  return preview;
}

function readSessionId(request: ReturnType<Route['request']>): string {
  const sessionId = request.headers()['x-session-id'];

  if (!sessionId) {
    throw new Error(
      `Missing x-session-id header for ${request.method()} ${request.url()}`,
    );
  }

  return sessionId;
}

function normalizeApiPath(pathname: string): string {
  return pathname.startsWith('/api/') ? pathname.slice(4) : pathname;
}

function jsonResponse(
  data: unknown,
  status = 200,
): {
  status: number;
  contentType: string;
  headers: Record<string, string>;
  body: string;
} {
  return {
    status,
    contentType: 'application/json',
    headers: corsHeaders(),
    body: JSON.stringify(data),
  };
}

function corsHeaders(): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': '*',
  };
}

function preflightHeaders(): Record<string, string> {
  return {
    ...corsHeaders(),
    'Access-Control-Allow-Headers': 'content-type, x-session-id',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Max-Age': '600',
  };
}
