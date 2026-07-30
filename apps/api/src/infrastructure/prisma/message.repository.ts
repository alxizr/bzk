import type { Message } from '@bzk/contracts';

import type { MessageRepository } from '../../modules/conversations/application/ports/index.js';
import type { ConversationMessageRecord } from '../../modules/conversations/conversations.types.js';
import { toMessageContract } from '../../modules/conversations/conversations.mapper.js';
import { Prisma, type PrismaClient } from '../db/index.js';

/**
 * E12-T2 (design-patterns.md SS4): outbound adapter implementing
 * MessageRepository. E5-T1 (finding C8): createMany now sets an explicit
 * `id` per row (the UI message's own stable id) instead of relying on
 * Prisma's `@default(cuid())`, and passes `skipDuplicates: true` as
 * defense-in-depth idempotency -- ConversationsService already filters out
 * ids that exist before calling this, but a duplicate insert must still be a
 * harmless no-op rather than a unique-constraint error, since this runs
 * inside a transaction that would otherwise abort the whole persist.
 */
export class PrismaMessageRepository implements MessageRepository {
  constructor(private readonly db: PrismaClient | Prisma.TransactionClient) {}

  async findAllByConversation(conversationId: string): Promise<Message[]> {
    const records = await this.db.message.findMany({
      where: { conversationId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    return records.map(toMessageContract);
  }

  async createMany(
    conversationId: string,
    records: ConversationMessageRecord[],
  ): Promise<void> {
    if (records.length === 0) {
      return;
    }

    await this.db.message.createMany({
      data: records.map((record) => ({
        id: record.id,
        conversationId,
        role: record.role,
        content: record.content,
        widget:
          record.widget === null
            ? Prisma.DbNull
            : (record.widget as unknown as Prisma.InputJsonValue),
        createdAt: record.createdAt,
      })),
      skipDuplicates: true,
    });
  }
}
