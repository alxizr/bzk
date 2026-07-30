import type { Conversation } from '@bzk/contracts';

import type { ConversationRepository } from '../../modules/conversations/application/ports/index.js';
import { toConversationContract } from '../../modules/conversations/conversations.mapper.js';
import { Prisma, type PrismaClient } from '../db/index.js';

const DEFAULT_CONVERSATION_TITLE = 'New conversation';

/**
 * E12-T2 (design-patterns.md SS4): outbound adapter implementing
 * ConversationRepository. Accepts either the top-level PrismaClient or a
 * transaction-scoped client (Prisma.TransactionClient) so PrismaUnitOfWork
 * can construct a transactional instance inside run() -- see SS5. No logic
 * change from the inline queries ConversationsService used to run directly;
 * this is a pure move behind the port.
 */
export class PrismaConversationRepository implements ConversationRepository {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient) {}

  async findById(id: string, sessionId: string): Promise<Conversation | null> {
    const record = await this.db.conversation.findFirst({
      where: { id, sessionId },
    });

    return record ? toConversationContract(record) : null;
  }

  async findAllBySession(sessionId: string): Promise<Conversation[]> {
    const records = await this.db.conversation.findMany({
      where: { sessionId },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'desc' }],
    });

    return records.map(toConversationContract);
  }

  async create(input: { sessionId: string }): Promise<Conversation> {
    const record = await this.db.conversation.create({
      data: {
        sessionId: input.sessionId,
        title: DEFAULT_CONVERSATION_TITLE,
        summary: null,
        status: 'active',
        messageCount: 0,
        lastMessageAt: null,
      },
    });

    return toConversationContract(record);
  }

  async updateTitle(id: string, title: string): Promise<Conversation> {
    const record = await this.db.conversation.update({
      where: { id },
      data: { title },
    });

    return toConversationContract(record);
  }

  async updateStatus(
    id: string,
    status: Conversation['status'],
  ): Promise<Conversation> {
    const record = await this.db.conversation.update({
      where: { id },
      data: { status },
    });

    return toConversationContract(record);
  }

  async upsertFromTranscript(input: {
    id: string;
    sessionId: string;
    title: string;
    summary: string | null;
    messageCount: number;
    lastMessageAt: Date;
  }): Promise<Conversation> {
    // E5-T4 (finding C6): the `update` branch used to also set
    // `status: 'active'`, so replying to an archived conversation silently
    // un-archived it. Decision (confirmed with the user): archived stays
    // archived even after a reply -- `status` is deliberately absent here so
    // Prisma leaves the existing value untouched. `create` keeps it: a
    // brand-new conversation is always active.
    const record = await this.db.conversation.upsert({
      where: { id: input.id },
      create: {
        id: input.id,
        sessionId: input.sessionId,
        title: input.title,
        summary: input.summary,
        status: 'active',
        messageCount: input.messageCount,
        lastMessageAt: input.lastMessageAt,
      },
      update: {
        sessionId: input.sessionId,
        title: input.title,
        summary: input.summary,
        messageCount: input.messageCount,
        lastMessageAt: input.lastMessageAt,
      },
    });

    return toConversationContract(record);
  }

  async delete(id: string): Promise<void> {
    await this.db.conversation.delete({ where: { id } });
  }
}
