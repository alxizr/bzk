import type { Message } from '@bzk/contracts';

import type { ConversationMessageRecord } from '../../conversations.types.js';

/**
 * E12-T1 (design-patterns.md §4): message-side counterpart to
 * ConversationRepository. E5-T1 (finding C8) replaced the original
 * delete-and-recreate write shape with an idempotent append: `createMany`
 * only ever inserts messages not already stored (by their stable id), and
 * existing rows are never deleted or touched again -- there is deliberately
 * no `deleteAllByConversation` method.
 */
export interface MessageRepository {
  findAllByConversation(conversationId: string): Promise<Message[]>;
  createMany(
    conversationId: string,
    records: ConversationMessageRecord[],
  ): Promise<void>;
}

export const MESSAGE_REPOSITORY = Symbol('MessageRepository');
