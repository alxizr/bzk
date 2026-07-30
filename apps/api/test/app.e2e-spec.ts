import 'reflect-metadata';

import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { PrismaClient } from '@bzk/db';

import {
  PrismaConversationRepository,
  PrismaMessageRepository,
  PrismaUnitOfWork,
} from '../src/infrastructure/prisma/index.js';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  CONVERSATION_REPOSITORY,
  MESSAGE_REPOSITORY,
  UNIT_OF_WORK,
} from '../src/modules/conversations/application/ports/index.js';
import { ConversationsController } from '../src/modules/conversations/conversations.controller.js';
import { ConversationsService } from '../src/modules/conversations/conversations.service.js';

type ConversationStatus = 'active' | 'archived';
type MessageRole = 'system' | 'user' | 'assistant' | 'tool';
type SortDirection = 'asc' | 'desc';

type StoredConversation = {
  id: string;
  sessionId: string;
  title: string;
  summary: string | null;
  status: ConversationStatus;
  messageCount: number;
  lastMessageAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type StoredMessage = {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  widget: unknown;
  createdAt: Date;
  updatedAt: Date;
};

type ConversationDbHarness = {
  client: PrismaClient;
  reset: () => void;
  seedConversation: (conversation: StoredConversation) => void;
  seedMessage: (message: StoredMessage) => void;
};

const API_PREFIX = '/api/conversations';
const SESSION_ALPHA = 'session-alpha';
const SESSION_BETA = 'session-beta';

const BASE_MUTATION_TIME = new Date('2026-07-25T00:00:00.000Z');
const SEED_ALPHA_CREATED_AT = new Date('2026-07-24T23:59:50.000Z');
const SEED_ALPHA_LAST_MESSAGE_AT = new Date('2026-07-24T23:59:59.000Z');
const SEED_BETA_CREATED_AT = new Date('2026-07-24T11:59:59.000Z');
const SEED_BETA_LAST_MESSAGE_AT = new Date('2026-07-24T12:00:00.000Z');

const alphaThreadSeed: StoredConversation = {
  id: 'alpha-thread',
  sessionId: SESSION_ALPHA,
  title: 'Budget picks 2026',
  summary: null,
  status: 'active',
  messageCount: 2,
  lastMessageAt: SEED_ALPHA_LAST_MESSAGE_AT,
  createdAt: SEED_ALPHA_CREATED_AT,
  updatedAt: SEED_ALPHA_LAST_MESSAGE_AT,
};

const alphaThreadMessages: StoredMessage[] = [
  {
    id: 'alpha-message-1',
    conversationId: 'alpha-thread',
    role: 'user',
    content: 'Budget picks 2026',
    widget: null,
    createdAt: SEED_ALPHA_CREATED_AT,
    updatedAt: SEED_ALPHA_CREATED_AT,
  },
  {
    id: 'alpha-message-2',
    conversationId: 'alpha-thread',
    role: 'assistant',
    content: 'Try these options.',
    widget: null,
    createdAt: SEED_ALPHA_LAST_MESSAGE_AT,
    updatedAt: SEED_ALPHA_LAST_MESSAGE_AT,
  },
];

const betaThreadSeed: StoredConversation = {
  id: 'beta-thread',
  sessionId: SESSION_BETA,
  title: 'Private beta conversation',
  summary: null,
  status: 'active',
  messageCount: 1,
  lastMessageAt: SEED_BETA_LAST_MESSAGE_AT,
  createdAt: SEED_BETA_CREATED_AT,
  updatedAt: SEED_BETA_LAST_MESSAGE_AT,
};

const betaThreadMessages: StoredMessage[] = [
  {
    id: 'beta-message-1',
    conversationId: 'beta-thread',
    role: 'user',
    content: 'Keep this private.',
    widget: null,
    createdAt: SEED_BETA_LAST_MESSAGE_AT,
    updatedAt: SEED_BETA_LAST_MESSAGE_AT,
  },
];

function createConversationDbHarness(): ConversationDbHarness {
  const conversations = new Map<string, StoredConversation>();
  const messages = new Map<string, StoredMessage[]>();
  let conversationSequence = 1;
  let messageSequence = 1;
  let mutationSequence = 0;

  const nextMutationTimestamp = () =>
    new Date(BASE_MUTATION_TIME.getTime() + mutationSequence++ * 1000);
  const client = {} as PrismaClient;

  const cloneConversation = (
    conversation: StoredConversation,
  ): StoredConversation => ({
    ...conversation,
    lastMessageAt: conversation.lastMessageAt
      ? new Date(conversation.lastMessageAt)
      : null,
    createdAt: new Date(conversation.createdAt),
    updatedAt: new Date(conversation.updatedAt),
  });

  const cloneMessage = (message: StoredMessage): StoredMessage => ({
    ...message,
    createdAt: new Date(message.createdAt),
    updatedAt: new Date(message.updatedAt),
  });

  const compareValues = (left: unknown, right: unknown): number => {
    if (left === right) {
      return 0;
    }

    if (left instanceof Date && right instanceof Date) {
      return left.getTime() - right.getTime();
    }

    if (typeof left === 'number' && typeof right === 'number') {
      return left - right;
    }

    if (typeof left === 'string' && typeof right === 'string') {
      return left.localeCompare(right);
    }

    return String(left).localeCompare(String(right));
  };

  const sortRows = <T extends Record<string, unknown>>(
    rows: T[],
    orderBy?: Array<Record<string, SortDirection>>,
  ): T[] => {
    if (!orderBy || orderBy.length === 0) {
      return [...rows];
    }

    return [...rows].sort((left, right) => {
      for (const clause of orderBy) {
        const entry = Object.entries(clause)[0];

        if (!entry) {
          continue;
        }

        const [field, direction] = entry;
        const comparison = compareValues(left[field], right[field]);

        if (comparison !== 0) {
          return direction === 'asc' ? comparison : -comparison;
        }
      }

      return 0;
    });
  };

  const seedConversation = (conversation: StoredConversation) => {
    conversations.set(conversation.id, cloneConversation(conversation));

    if (!messages.has(conversation.id)) {
      messages.set(conversation.id, []);
    }
  };

  const seedMessage = (message: StoredMessage) => {
    const existingMessages = messages.get(message.conversationId) ?? [];
    existingMessages.push(cloneMessage(message));
    messages.set(message.conversationId, existingMessages);
  };

  const reset = () => {
    conversations.clear();
    messages.clear();
    conversationSequence = 1;
    messageSequence = 1;
    mutationSequence = 0;
  };

  Object.assign(client, {
    conversation: {
      create: async ({
        data,
      }: {
        data: {
          id?: string;
          sessionId: string;
          title: string;
          summary: null;
          status: ConversationStatus;
          messageCount: number;
          lastMessageAt: Date | null;
        };
      }) => {
        const timestamp = nextMutationTimestamp();
        const conversation: StoredConversation = {
          id: data.id ?? `conversation-${conversationSequence++}`,
          sessionId: data.sessionId,
          title: data.title,
          summary: data.summary,
          status: data.status,
          messageCount: data.messageCount,
          lastMessageAt: data.lastMessageAt,
          createdAt: timestamp,
          updatedAt: timestamp,
        };

        conversations.set(conversation.id, conversation);

        if (!messages.has(conversation.id)) {
          messages.set(conversation.id, []);
        }

        return cloneConversation(conversation);
      },
      findMany: async ({
        where,
        orderBy,
      }: {
        where?: {
          sessionId?: string;
        };
        orderBy?: Array<Record<string, SortDirection>>;
      }) => {
        const rows = [...conversations.values()].filter(
          (conversation) =>
            where?.sessionId === undefined ||
            conversation.sessionId === where.sessionId,
        );

        return sortRows(rows, orderBy).map(cloneConversation);
      },
      findFirst: async ({
        where,
      }: {
        where: {
          id: string;
          sessionId: string;
        };
      }) => {
        const conversation = conversations.get(where.id);

        if (!conversation || conversation.sessionId !== where.sessionId) {
          return null;
        }

        return cloneConversation(conversation);
      },
      update: async ({
        where,
        data,
      }: {
        where: {
          id: string;
        };
        data: Partial<
          Pick<
            StoredConversation,
            | 'sessionId'
            | 'title'
            | 'summary'
            | 'status'
            | 'messageCount'
            | 'lastMessageAt'
          >
        >;
      }) => {
        const conversation = conversations.get(where.id);

        if (!conversation) {
          throw new Error(`Conversation ${where.id} not found`);
        }

        const updatedConversation: StoredConversation = {
          ...conversation,
          ...data,
          updatedAt: nextMutationTimestamp(),
        };

        conversations.set(where.id, updatedConversation);

        return cloneConversation(updatedConversation);
      },
      delete: async ({
        where,
      }: {
        where: {
          id: string;
        };
      }) => {
        const conversation = conversations.get(where.id);

        if (!conversation) {
          throw new Error(`Conversation ${where.id} not found`);
        }

        conversations.delete(where.id);
        messages.delete(where.id);

        return cloneConversation(conversation);
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: {
          id: string;
        };
        create: {
          id?: string;
          sessionId: string;
          title: string;
          summary: null;
          status: ConversationStatus;
          messageCount: number;
          lastMessageAt: Date | null;
        };
        update: Partial<
          Pick<
            StoredConversation,
            | 'sessionId'
            | 'title'
            | 'summary'
            | 'status'
            | 'messageCount'
            | 'lastMessageAt'
          >
        >;
      }) => {
        const existingConversation = conversations.get(where.id);

        if (existingConversation) {
          const updatedConversation: StoredConversation = {
            ...existingConversation,
            ...update,
            updatedAt: nextMutationTimestamp(),
          };

          conversations.set(where.id, updatedConversation);

          return cloneConversation(updatedConversation);
        }

        const timestamp = nextMutationTimestamp();
        const createdConversation: StoredConversation = {
          id: create.id ?? where.id,
          sessionId: create.sessionId,
          title: create.title,
          summary: create.summary,
          status: create.status,
          messageCount: create.messageCount,
          lastMessageAt: create.lastMessageAt,
          createdAt: timestamp,
          updatedAt: timestamp,
        };

        conversations.set(where.id, createdConversation);

        if (!messages.has(where.id)) {
          messages.set(where.id, []);
        }

        return cloneConversation(createdConversation);
      },
    },
    message: {
      deleteMany: async ({
        where,
      }: {
        where: {
          conversationId: string;
        };
      }) => {
        const existingMessages = messages.get(where.conversationId) ?? [];
        messages.set(where.conversationId, []);

        return {
          count: existingMessages.length,
        };
      },
      createMany: async ({
        data,
      }: {
        data: Array<{
          conversationId: string;
          role: MessageRole;
          content: string;
          widget: unknown;
          createdAt: Date;
        }>;
      }) => {
        let createdCount = 0;

        for (const entry of data) {
          const existingMessages = messages.get(entry.conversationId) ?? [];
          existingMessages.push({
            id: `message-${messageSequence++}`,
            conversationId: entry.conversationId,
            role: entry.role,
            content: entry.content,
            widget: entry.widget,
            createdAt: new Date(entry.createdAt),
            updatedAt: new Date(entry.createdAt),
          });
          messages.set(entry.conversationId, existingMessages);
          createdCount += 1;
        }

        return {
          count: createdCount,
        };
      },
      findMany: async ({
        where,
        orderBy,
      }: {
        where: {
          conversationId: string;
        };
        orderBy?: Array<Record<string, SortDirection>>;
      }) => {
        const rows = messages.get(where.conversationId) ?? [];

        return sortRows(rows, orderBy).map(cloneMessage);
      },
    },
    $transaction: async <T>(callback: (tx: PrismaClient) => Promise<T>) =>
      callback(client),
  });

  return {
    client,
    reset,
    seedConversation,
    seedMessage,
  };
}

function seedConversationThread(
  harness: ConversationDbHarness,
  conversation: StoredConversation,
  threadMessages: StoredMessage[],
) {
  harness.seedConversation(conversation);

  for (const message of threadMessages) {
    harness.seedMessage(message);
  }
}

function assertConversationNotFound(response: {
  status: number;
  body: {
    statusCode?: number;
    message?: string;
    error?: string;
  };
}) {
  expect(response.status).toBe(404);
  expect(response.body).toMatchObject({
    statusCode: 404,
    message: 'Conversation not found.',
    error: 'Not Found',
  });
}

const harness = createConversationDbHarness();

// E12-T2: ConversationsService depends on ports, not PrismaClient directly
// -- this harness module wires the same in-memory Prisma-shaped fake
// (harness.client) through the Prisma adapters, exactly the way
// ConversationsModule does in production, just with a fake client. (Redis
// removed 2026-07-26, follow-through on E5-T6 -- there is no snapshot
// cache to wire anymore.)
@Module({
  controllers: [ConversationsController],
  providers: [
    ConversationsService,
    {
      provide: PrismaClient,
      useValue: harness.client,
    },
    {
      provide: CONVERSATION_REPOSITORY,
      useFactory: (db: PrismaClient) => new PrismaConversationRepository(db),
      inject: [PrismaClient],
    },
    {
      provide: MESSAGE_REPOSITORY,
      useFactory: (db: PrismaClient) => new PrismaMessageRepository(db),
      inject: [PrismaClient],
    },
    {
      provide: UNIT_OF_WORK,
      useFactory: (db: PrismaClient) => new PrismaUnitOfWork(db),
      inject: [PrismaClient],
    },
  ],
})
class ConversationsE2EModule {}

let app: INestApplication;

beforeAll(async () => {
  app = await NestFactory.create(ConversationsE2EModule, { logger: false });
  app.setGlobalPrefix('api');
  await app.init();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  harness.reset();
  seedConversationThread(harness, alphaThreadSeed, alphaThreadMessages);
  seedConversationThread(harness, betaThreadSeed, betaThreadMessages);
});

describe('Conversations API e2e', () => {
  it('creates and lists conversations within each session', async () => {
    const createdConversationResponse = await request(app.getHttpServer())
      .post(`${API_PREFIX}`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(201);

    expect(createdConversationResponse.body).toEqual({
      id: 'conversation-1',
      sessionId: SESSION_ALPHA,
      title: 'New conversation',
      summary: null,
      status: 'active',
      messageCount: 0,
      lastMessageAt: null,
      createdAt: BASE_MUTATION_TIME.toISOString(),
      updatedAt: BASE_MUTATION_TIME.toISOString(),
    });

    const alphaSessionListResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(200);

    expect(alphaSessionListResponse.body).toEqual({
      conversations: [
        {
          id: 'conversation-1',
          title: 'New conversation',
          summary: null,
          status: 'active',
          messageCount: 0,
          lastMessageAt: null,
          createdAt: BASE_MUTATION_TIME.toISOString(),
          updatedAt: BASE_MUTATION_TIME.toISOString(),
        },
        {
          id: 'alpha-thread',
          title: 'Budget picks 2026',
          summary: null,
          status: 'active',
          messageCount: 2,
          lastMessageAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
          createdAt: SEED_ALPHA_CREATED_AT.toISOString(),
          updatedAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
        },
      ],
    });

    const betaSessionListResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}`)
      .set('x-session-id', SESSION_BETA)
      .expect(200);

    expect(betaSessionListResponse.body).toEqual({
      conversations: [
        {
          id: 'beta-thread',
          title: 'Private beta conversation',
          summary: null,
          status: 'active',
          messageCount: 1,
          lastMessageAt: SEED_BETA_LAST_MESSAGE_AT.toISOString(),
          createdAt: SEED_BETA_CREATED_AT.toISOString(),
          updatedAt: SEED_BETA_LAST_MESSAGE_AT.toISOString(),
        },
      ],
    });
  });

  it('loads, renames, archives, and deletes a conversation for the owning session', async () => {
    const initialDetailResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(200);

    expect(initialDetailResponse.body).toEqual({
      conversation: {
        id: 'alpha-thread',
        sessionId: SESSION_ALPHA,
        title: 'Budget picks 2026',
        summary: null,
        status: 'active',
        messageCount: 2,
        lastMessageAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
        createdAt: SEED_ALPHA_CREATED_AT.toISOString(),
        updatedAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
      },
      messages: [
        {
          id: 'alpha-message-1',
          conversationId: 'alpha-thread',
          role: 'user',
          content: 'Budget picks 2026',
          widget: null,
          createdAt: SEED_ALPHA_CREATED_AT.toISOString(),
          updatedAt: SEED_ALPHA_CREATED_AT.toISOString(),
        },
        {
          id: 'alpha-message-2',
          conversationId: 'alpha-thread',
          role: 'assistant',
          content: 'Try these options.',
          widget: null,
          createdAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
          updatedAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
        },
      ],
    });

    const renameResponse = await request(app.getHttpServer())
      .post(`${API_PREFIX}/alpha-thread/rename`)
      .set('x-session-id', SESSION_ALPHA)
      .send({ title: '  Quarterly Review  ' })
      .expect(201);

    expect(renameResponse.body).toEqual({
      id: 'alpha-thread',
      sessionId: SESSION_ALPHA,
      title: 'Quarterly Review',
      summary: null,
      status: 'active',
      messageCount: 2,
      lastMessageAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
      createdAt: SEED_ALPHA_CREATED_AT.toISOString(),
      updatedAt: BASE_MUTATION_TIME.toISOString(),
    });

    const renamedDetailResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(200);

    expect(renamedDetailResponse.body).toEqual({
      conversation: {
        ...initialDetailResponse.body.conversation,
        title: 'Quarterly Review',
        updatedAt: BASE_MUTATION_TIME.toISOString(),
      },
      messages: initialDetailResponse.body.messages,
    });

    const archiveResponse = await request(app.getHttpServer())
      .post(`${API_PREFIX}/alpha-thread/archive`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(201);

    expect(archiveResponse.body).toEqual({
      id: 'alpha-thread',
      sessionId: SESSION_ALPHA,
      title: 'Quarterly Review',
      summary: null,
      status: 'archived',
      messageCount: 2,
      lastMessageAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
      createdAt: SEED_ALPHA_CREATED_AT.toISOString(),
      updatedAt: new Date(BASE_MUTATION_TIME.getTime() + 1000).toISOString(),
    });

    const archivedDetailResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(200);

    expect(archivedDetailResponse.body).toEqual({
      conversation: {
        ...initialDetailResponse.body.conversation,
        title: 'Quarterly Review',
        status: 'archived',
        updatedAt: new Date(BASE_MUTATION_TIME.getTime() + 1000).toISOString(),
      },
      messages: initialDetailResponse.body.messages,
    });

    // Bug found via live testing: archiving previously had no reverse
    // action anywhere in the app.
    const unarchiveResponse = await request(app.getHttpServer())
      .post(`${API_PREFIX}/alpha-thread/unarchive`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(201);

    expect(unarchiveResponse.body).toEqual({
      ...archiveResponse.body,
      status: 'active',
      updatedAt: new Date(BASE_MUTATION_TIME.getTime() + 2000).toISOString(),
    });

    await request(app.getHttpServer())
      .delete(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(204);

    const deletedDetailResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(404);

    assertConversationNotFound(deletedDetailResponse);
  });

  it('rejects cross-session access to conversation records', async () => {
    const getResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_BETA)
      .expect(404);

    assertConversationNotFound(getResponse);

    const renameResponse = await request(app.getHttpServer())
      .post(`${API_PREFIX}/alpha-thread/rename`)
      .set('x-session-id', SESSION_BETA)
      .send({ title: 'Wrong session rename' })
      .expect(404);

    assertConversationNotFound(renameResponse);

    const archiveResponse = await request(app.getHttpServer())
      .post(`${API_PREFIX}/alpha-thread/archive`)
      .set('x-session-id', SESSION_BETA)
      .expect(404);

    assertConversationNotFound(archiveResponse);

    const unarchiveResponse = await request(app.getHttpServer())
      .post(`${API_PREFIX}/alpha-thread/unarchive`)
      .set('x-session-id', SESSION_BETA)
      .expect(404);

    assertConversationNotFound(unarchiveResponse);

    const deleteResponse = await request(app.getHttpServer())
      .delete(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_BETA)
      .expect(404);

    assertConversationNotFound(deleteResponse);

    const owningSessionDetailResponse = await request(app.getHttpServer())
      .get(`${API_PREFIX}/alpha-thread`)
      .set('x-session-id', SESSION_ALPHA)
      .expect(200);

    expect(owningSessionDetailResponse.body).toEqual({
      conversation: {
        id: 'alpha-thread',
        sessionId: SESSION_ALPHA,
        title: 'Budget picks 2026',
        summary: null,
        status: 'active',
        messageCount: 2,
        lastMessageAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
        createdAt: SEED_ALPHA_CREATED_AT.toISOString(),
        updatedAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
      },
      messages: [
        {
          id: 'alpha-message-1',
          conversationId: 'alpha-thread',
          role: 'user',
          content: 'Budget picks 2026',
          widget: null,
          createdAt: SEED_ALPHA_CREATED_AT.toISOString(),
          updatedAt: SEED_ALPHA_CREATED_AT.toISOString(),
        },
        {
          id: 'alpha-message-2',
          conversationId: 'alpha-thread',
          role: 'assistant',
          content: 'Try these options.',
          widget: null,
          createdAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
          updatedAt: SEED_ALPHA_LAST_MESSAGE_AT.toISOString(),
        },
      ],
    });
  });
});
