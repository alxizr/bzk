import type { UIMessage } from 'ai';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ConversationsService } from './conversations.service.js';

const fetchMock = vi.fn<
  (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>
>(async () => {
  throw new Error('Unexpected fetch');
});

const baseConversation = {
  id: 'conversation-1',
  sessionId: 'session-1',
  title: 'Best budget headphones',
  summary: null,
  status: 'active' as const,
  messageCount: 2,
  lastMessageAt: '2026-07-25T00:00:01.000Z',
  createdAt: '2026-07-25T00:00:00.000Z',
  updatedAt: '2026-07-25T00:00:01.000Z',
};

const createdConversation = {
  id: 'conversation-2',
  sessionId: 'session-1',
  title: 'New conversation',
  summary: null,
  status: 'active' as const,
  messageCount: 0,
  lastMessageAt: null,
  createdAt: '2026-07-25T00:00:10.000Z',
  updatedAt: '2026-07-25T00:00:10.000Z',
};

const updatedConversation = {
  ...baseConversation,
  title: 'Updated Title',
  status: 'archived' as const,
  updatedAt: '2026-07-25T00:00:02.000Z',
};

const messageFixtures = [
  {
    id: 'message-1',
    conversationId: 'conversation-1',
    role: 'user' as const,
    content: 'Best budget headphones',
    widget: null,
    createdAt: '2026-07-25T00:00:00.000Z',
    updatedAt: '2026-07-25T00:00:00.000Z',
  },
  {
    id: 'message-2',
    conversationId: 'conversation-1',
    role: 'assistant' as const,
    content: 'Here are the top picks.',
    widget: {
      kind: 'product-results' as const,
      title: 'Product recommendations',
      groups: [
        {
          query: 'Best budget headphones',
          products: [
            {
              id: 1,
              title: 'Budget Beats',
              description: 'Affordable audio',
              category: 'audio',
              price: 49,
              thumbnail: 'https://example.com/budget-beats.jpg',
              brand: 'BeatCo',
              rating: 4.6,
            },
          ],
        },
      ],
    },
    createdAt: '2026-07-25T00:00:01.000Z',
    updatedAt: '2026-07-25T00:00:01.000Z',
  },
];

// E12-T2: ConversationsService now depends only on three ports
// (ConversationRepository, MessageRepository, UnitOfWork -- the Redis
// ConversationSnapshotCache was removed entirely, see the 2026-07-26 Redis
// removal following E5-T6), so the test doubles are simple mocks of those
// interfaces instead of a hand-rolled Prisma fake -- exactly the payoff
// design-patterns.md SS4 describes.
const conversationsRepo = {
  findById: vi.fn(),
  findAllBySession: vi.fn(),
  create: vi.fn(),
  updateTitle: vi.fn(),
  updateStatus: vi.fn(),
  upsertFromTranscript: vi.fn(),
  delete: vi.fn(),
};

const messagesRepo = {
  findAllByConversation: vi.fn(),
  createMany: vi.fn(),
};

const unitOfWork = {
  run: vi.fn(
    async (
      work: (repos: {
        conversations: typeof conversationsRepo;
        messages: typeof messagesRepo;
      }) => Promise<unknown>,
    ) => work({ conversations: conversationsRepo, messages: messagesRepo }),
  ),
};

function createService(): ConversationsService {
  return new ConversationsService(
    conversationsRepo as never,
    messagesRepo as never,
    unitOfWork as never,
  );
}

describe('ConversationsService', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    fetchMock.mockImplementation(async () => {
      throw new Error('Unexpected fetch');
    });

    conversationsRepo.create.mockResolvedValue(createdConversation);
    conversationsRepo.findAllBySession.mockResolvedValue([baseConversation]);
    conversationsRepo.findById.mockResolvedValue(baseConversation);
    conversationsRepo.updateTitle.mockImplementation(
      async (_id: string, title: string) => ({
        ...baseConversation,
        title,
        updatedAt: updatedConversation.updatedAt,
      }),
    );
    conversationsRepo.updateStatus.mockImplementation(
      async (_id: string, status: 'active' | 'archived') => ({
        ...baseConversation,
        status,
        updatedAt: updatedConversation.updatedAt,
      }),
    );
    conversationsRepo.delete.mockResolvedValue(undefined);
    conversationsRepo.upsertFromTranscript.mockImplementation(
      async (input: {
        id: string;
        sessionId: string;
        title: string;
        summary: string | null;
        messageCount: number;
        lastMessageAt: Date;
      }) => ({
        ...baseConversation,
        id: input.id,
        sessionId: input.sessionId,
        title: input.title,
        summary: input.summary,
        messageCount: input.messageCount,
        lastMessageAt: input.lastMessageAt.toISOString(),
      }),
    );
    messagesRepo.createMany.mockResolvedValue(undefined);
    messagesRepo.findAllByConversation.mockResolvedValue(messageFixtures);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('persists a full conversation transcript and product widget payloads', async () => {
    const service = createService();
    const messages = [
      {
        id: 'user-1',
        role: 'user',
        parts: [{ type: 'text', text: 'Best budget headphones' }],
      },
      {
        id: 'assistant-1',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Here are the top picks.' },
          {
            type: 'tool-result',
            toolCallId: 'tool-1',
            toolName: 'route_product_request',
            output: {
              kind: 'request',
              products: [
                {
                  id: 1,
                  title: 'Budget Beats',
                  description: 'Affordable audio',
                  category: 'audio',
                  price: 49,
                  thumbnail: 'https://example.com/budget-beats.jpg',
                  brand: 'BeatCo',
                  rating: 4.6,
                },
              ],
            },
          },
        ],
      },
    ] as UIMessage[];

    const result = await service.persistTranscript({
      conversationId: 'conversation-1',
      sessionId: 'session-1',
      messages,
    });

    expect(unitOfWork.run).toHaveBeenCalledTimes(1);

    expect(conversationsRepo.upsertFromTranscript).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'conversation-1',
        sessionId: 'session-1',
        title: 'Best budget headphones',
        summary:
          'Asked: Best budget headphones • Latest: Here are the top picks.',
        messageCount: 2,
      }),
    );

    expect(messagesRepo.createMany).toHaveBeenCalledWith(
      'conversation-1',
      expect.arrayContaining([
        expect.objectContaining({
          role: 'assistant',
          content: 'Here are the top picks.',
          widget: expect.objectContaining({
            kind: 'product-results',
            groups: [
              expect.objectContaining({ query: 'Best budget headphones' }),
            ],
          }),
        }),
      ]),
    );

    expect(result.conversation).toMatchObject({
      id: 'conversation-1',
      sessionId: 'session-1',
      title: 'Best budget headphones',
      summary:
        'Asked: Best budget headphones • Latest: Here are the top picks.',
      messageCount: 2,
    });

    expect(result.messages).toHaveLength(2);
  });

  // Bug found via live testing: a real Postgres instance rejects the
  // Message.createMany insert with "Foreign key constraint violated on
  // Message_conversationId_fkey" when nothing has upserted the Conversation
  // row yet -- true on a brand-new conversation's very first persist call.
  // These fakes don't enforce a real FK, so this test can't reproduce that
  // failure directly; what it can and must verify is the call order that
  // prevents it: upsertFromTranscript before createMany whenever there is no
  // existing message history for this conversation id.
  it('upserts the conversation before inserting messages on a brand-new conversation', async () => {
    messagesRepo.findAllByConversation.mockResolvedValue([]);
    const callOrder: string[] = [];
    conversationsRepo.upsertFromTranscript.mockImplementation(
      async (input: {
        id: string;
        sessionId: string;
        title: string;
        summary: string | null;
        messageCount: number;
        lastMessageAt: Date;
      }) => {
        callOrder.push('upsertFromTranscript');
        return {
          ...baseConversation,
          id: input.id,
          sessionId: input.sessionId,
          title: input.title,
          summary: input.summary,
          messageCount: input.messageCount,
          lastMessageAt: input.lastMessageAt.toISOString(),
        };
      },
    );
    messagesRepo.createMany.mockImplementation(async () => {
      callOrder.push('createMany');
      // Simulates the fixed conversation now existing for the post-insert
      // read below.
      messagesRepo.findAllByConversation.mockResolvedValue(messageFixtures);
    });

    const service = createService();
    await service.persistTranscript({
      conversationId: 'conversation-new',
      sessionId: 'session-1',
      messages: [
        {
          id: 'user-1',
          role: 'user',
          parts: [{ type: 'text', text: 'Best budget headphones' }],
        },
      ] as UIMessage[],
    });

    expect(callOrder).toEqual([
      'upsertFromTranscript',
      'createMany',
      'upsertFromTranscript',
    ]);
    expect(conversationsRepo.upsertFromTranscript).toHaveBeenCalledTimes(2);
  });

  it('creates, lists, and returns session-scoped conversations', async () => {
    const service = createService();

    const created = await service.createConversation('session-1');
    const conversations = await service.listConversations('session-1');

    expect(conversationsRepo.create).toHaveBeenCalledWith({
      sessionId: 'session-1',
    });

    expect(created).toMatchObject({
      id: 'conversation-2',
      sessionId: 'session-1',
      title: 'New conversation',
      messageCount: 0,
    });

    expect(conversationsRepo.findAllBySession).toHaveBeenCalledWith(
      'session-1',
    );

    expect(conversations).toEqual([
      expect.objectContaining({
        id: 'conversation-1',
        title: 'Best budget headphones',
        messageCount: 2,
      }),
    ]);
  });

  describe('listConversations archived filtering (E5-T3, finding C6)', () => {
    const archivedConversation = {
      ...baseConversation,
      id: 'conversation-archived',
      status: 'archived' as const,
    };

    it('hides archived conversations by default', async () => {
      conversationsRepo.findAllBySession.mockResolvedValue([
        baseConversation,
        archivedConversation,
      ]);

      const service = createService();
      const conversations = await service.listConversations('session-1');

      expect(conversations.map((c) => c.id)).toEqual(['conversation-1']);
    });

    it('returns archived conversations too when includeArchived is true', async () => {
      conversationsRepo.findAllBySession.mockResolvedValue([
        baseConversation,
        archivedConversation,
      ]);

      const service = createService();
      const conversations = await service.listConversations('session-1', true);

      expect(conversations.map((c) => c.id).sort()).toEqual([
        'conversation-1',
        'conversation-archived',
      ]);
    });
  });

  it('loads, renames, archives, and deletes a conversation within the same session', async () => {
    const service = createService();

    const detail = await service.getConversation('conversation-1', 'session-1');
    const renamed = await service.renameConversation(
      'conversation-1',
      'session-1',
      '  Updated Title  ',
    );
    const archived = await service.archiveConversation(
      'conversation-1',
      'session-1',
    );

    await service.deleteConversation('conversation-1', 'session-1');

    expect(conversationsRepo.findById).toHaveBeenCalledWith(
      'conversation-1',
      'session-1',
    );

    expect(detail.conversation).toMatchObject({
      id: 'conversation-1',
      sessionId: 'session-1',
      title: 'Best budget headphones',
      messageCount: 2,
    });
    expect(detail.messages).toHaveLength(2);

    expect(conversationsRepo.updateTitle).toHaveBeenCalledWith(
      'conversation-1',
      'Updated Title',
    );
    expect(renamed).toMatchObject({
      id: 'conversation-1',
      title: 'Updated Title',
    });

    expect(conversationsRepo.updateStatus).toHaveBeenCalledWith(
      'conversation-1',
      'archived',
    );
    expect(archived).toMatchObject({
      id: 'conversation-1',
      status: 'archived',
    });

    expect(conversationsRepo.delete).toHaveBeenCalledWith('conversation-1');
  });

  it('unarchives a conversation back to active (bug found via live testing: archiving previously had no reverse action)', async () => {
    const service = createService();

    const unarchived = await service.unarchiveConversation(
      'conversation-1',
      'session-1',
    );

    expect(conversationsRepo.updateStatus).toHaveBeenCalledWith(
      'conversation-1',
      'active',
    );
    expect(unarchived).toMatchObject({
      id: 'conversation-1',
      status: 'active',
    });
  });

  it('never calls fetch -- persistence has no catalog fallback path', async () => {
    // First call: the pre-insert existing-ids check for this brand-new
    // conversation finds nothing yet. Second call: the post-insert read
    // returns the two messages this turn just appended.
    messagesRepo.findAllByConversation
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          id: 'message-3',
          conversationId: 'conversation-1',
          role: 'user' as const,
          content: 'I need a new watch for men',
          widget: null,
          createdAt: '2026-07-25T00:00:20.000Z',
          updatedAt: '2026-07-25T00:00:20.000Z',
        },
        {
          id: 'message-4',
          conversationId: 'conversation-1',
          role: 'assistant' as const,
          content: 'Here are a few options.',
          widget: null,
          createdAt: '2026-07-25T00:00:21.000Z',
          updatedAt: '2026-07-25T00:00:21.000Z',
        },
      ]);

    const service = createService();
    const result = await service.persistTranscript({
      conversationId: 'conversation-3',
      sessionId: 'session-1',
      messages: [
        {
          id: 'user-1',
          role: 'user',
          parts: [{ type: 'text', text: 'I need a new watch for men' }],
        },
        {
          id: 'assistant-1',
          role: 'assistant',
          parts: [{ type: 'text', text: 'Here are a few options.' }],
        },
      ] as UIMessage[],
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.messages[1]).toMatchObject({
      role: 'assistant',
      content: 'Here are a few options.',
      widget: null,
    });
  });

  describe('append-only persistence (E5-T1/E5-T2, finding C8)', () => {
    it('keeps the first message id/createdAt stable and messageCount equal to the row count across three turns', async () => {
      // A stateful in-memory fake, not canned mockResolvedValueOnce
      // sequences -- this is the only way to genuinely exercise "does a
      // repeated persistTranscript call actually behave idempotently" rather
      // than asserting against a script of pre-decided return values.
      const store = new Map<
        string,
        { id: string; role: string; content: string; createdAt: string }
      >();
      let sequence = 0;

      messagesRepo.findAllByConversation.mockImplementation(async () =>
        [...store.values()].map((message) => ({
          ...message,
          conversationId: 'conversation-1',
          widget: null,
          updatedAt: message.createdAt,
        })),
      );
      messagesRepo.createMany.mockImplementation(
        async (
          _conversationId: string,
          records: Array<{
            id: string;
            role: string;
            content: string;
            createdAt: Date;
          }>,
        ) => {
          for (const record of records) {
            if (store.has(record.id)) {
              continue;
            }
            store.set(record.id, {
              id: record.id,
              role: record.role,
              content: record.content,
              createdAt: `2026-07-25T00:00:${String(sequence++).padStart(2, '0')}.000Z`,
            });
          }
        },
      );

      const service = createService();

      function turnMessages(userText: string, assistantText: string) {
        return [
          ...[...store.values()].map((message) => ({
            id: message.id,
            role: message.role,
            parts: [{ type: 'text', text: message.content }],
          })),
          {
            id: `user-${userText}`,
            role: 'user',
            parts: [{ type: 'text', text: userText }],
          },
          {
            id: `assistant-${assistantText}`,
            role: 'assistant',
            parts: [{ type: 'text', text: assistantText }],
          },
        ] as UIMessage[];
      }

      const turn1 = await service.persistTranscript({
        conversationId: 'conversation-1',
        sessionId: 'session-1',
        messages: turnMessages('turn one', 'reply one'),
      });
      const firstMessageId = turn1.messages[0]?.id;
      const firstMessageCreatedAt = turn1.messages[0]?.createdAt;

      expect(turn1.messages).toHaveLength(2);
      expect(turn1.conversation.messageCount).toBe(2);

      const turn2 = await service.persistTranscript({
        conversationId: 'conversation-1',
        sessionId: 'session-1',
        messages: turnMessages('turn two', 'reply two'),
      });

      expect(turn2.messages).toHaveLength(4);
      expect(turn2.conversation.messageCount).toBe(4);
      expect(turn2.messages[0]?.id).toBe(firstMessageId);
      expect(turn2.messages[0]?.createdAt).toBe(firstMessageCreatedAt);

      const turn3 = await service.persistTranscript({
        conversationId: 'conversation-1',
        sessionId: 'session-1',
        messages: turnMessages('turn three', 'reply three'),
      });

      expect(turn3.messages).toHaveLength(6);
      expect(turn3.conversation.messageCount).toBe(6);
      expect(turn3.messages[0]?.id).toBe(firstMessageId);
      expect(turn3.messages[0]?.createdAt).toBe(firstMessageCreatedAt);

      // createMany is only ever asked to insert the two brand-new messages
      // each turn -- never the ones already stored.
      expect(messagesRepo.createMany).toHaveBeenLastCalledWith(
        'conversation-1',
        expect.arrayContaining([
          expect.objectContaining({ content: 'turn three' }),
          expect.objectContaining({ content: 'reply three' }),
        ]),
      );
      const lastCallRecords = messagesRepo.createMany.mock.calls.at(-1)?.[1] as
        unknown[] | undefined;
      expect(lastCallRecords).toHaveLength(2);
    });
  });

  describe('deriveRetrievalContext (E4-T7, finding C5)', () => {
    it('derives lastSearchQuery and lastCategorySlug from the most recent widget', async () => {
      const service = createService();

      const context = await service.deriveRetrievalContext(
        'conversation-1',
        'session-1',
      );

      expect(context).toEqual({
        lastSearchQuery: 'Best budget headphones',
        lastCategorySlug: 'audio',
      });
    });

    it('omits lastCategorySlug when the widget spans more than one category', async () => {
      messagesRepo.findAllByConversation.mockResolvedValueOnce([
        messageFixtures[0],
        {
          ...messageFixtures[1],
          widget: {
            kind: 'product-results',
            title: 'Product recommendations',
            groups: [
              {
                query: 'Best budget headphones',
                products: [
                  {
                    id: 1,
                    title: 'Budget Beats',
                    description: 'Affordable audio',
                    category: 'audio',
                    price: 49,
                    thumbnail: 'https://example.com/budget-beats.jpg',
                    brand: 'BeatCo',
                    rating: 4.6,
                  },
                  {
                    id: 2,
                    title: 'Phone Case',
                    description: 'Protective case',
                    category: 'mobile-accessories',
                    price: 15,
                    thumbnail: 'https://example.com/case.jpg',
                    brand: 'CaseCo',
                    rating: 4.1,
                  },
                ],
              },
            ],
          },
        },
      ]);

      const service = createService();

      const context = await service.deriveRetrievalContext(
        'conversation-1',
        'session-1',
      );

      expect(context).toEqual({
        lastSearchQuery: 'Best budget headphones',
        lastCategorySlug: undefined,
      });
    });

    it('returns undefined for a conversation that does not exist yet', async () => {
      conversationsRepo.findById.mockResolvedValueOnce(null);

      const service = createService();

      const context = await service.deriveRetrievalContext(
        'brand-new-conversation',
        'session-1',
      );

      expect(context).toBeUndefined();
    });

    it('returns undefined when no message in the conversation has a widget yet', async () => {
      messagesRepo.findAllByConversation.mockResolvedValueOnce([
        {
          id: 'message-5',
          conversationId: 'conversation-1',
          role: 'user' as const,
          content: 'hello',
          widget: null,
          createdAt: '2026-07-25T00:00:30.000Z',
          updatedAt: '2026-07-25T00:00:30.000Z',
        },
      ]);

      const service = createService();

      const context = await service.deriveRetrievalContext(
        'conversation-1',
        'session-1',
      );

      expect(context).toBeUndefined();
    });
  });

  describe('derivePriorProductGroups', () => {
    it('collects every product group in the transcript, oldest first', async () => {
      const service = createService();

      const groups = await service.derivePriorProductGroups(
        'conversation-1',
        'session-1',
      );

      expect(groups).toHaveLength(1);
      expect(groups[0]?.query).toBe('Best budget headphones');
    });

    it('returns an empty array when no message carries a widget', async () => {
      messagesRepo.findAllByConversation.mockResolvedValueOnce([
        {
          id: 'message-1',
          conversationId: 'conversation-1',
          role: 'user' as const,
          content: 'hello',
          widget: null,
          createdAt: '2026-07-25T00:00:30.000Z',
          updatedAt: '2026-07-25T00:00:30.000Z',
        },
      ]);

      const service = createService();

      await expect(
        service.derivePriorProductGroups('conversation-1', 'session-1'),
      ).resolves.toEqual([]);
    });

    it('returns an empty array for a conversation that does not exist', async () => {
      conversationsRepo.findById.mockResolvedValueOnce(null);

      const service = createService();

      await expect(
        service.derivePriorProductGroups('missing', 'session-1'),
      ).resolves.toEqual([]);
    });
  });
});
