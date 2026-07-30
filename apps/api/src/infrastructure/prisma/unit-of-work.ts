import type {
  TransactionalRepositories,
  UnitOfWork,
} from '../../modules/conversations/application/ports/index.js';
import type { PrismaClient } from '../db/index.js';

import { PrismaConversationRepository } from './conversation.repository.js';
import { PrismaMessageRepository } from './message.repository.js';

/**
 * E12-T2 (design-patterns.md SS5): the only place that knows persistTranscript
 * is a Prisma interactive transaction -- ConversationsService declares the
 * atomic boundary via `unitOfWork.run(...)` without knowing it's Prisma.
 * Repositories constructed inside `run()` share the transaction-scoped `tx`
 * client, matching the exact transactional semantics
 * `this.db.$transaction(async (tx) => ...)` had before this task -- no
 * logic change, only the seam.
 */
export class PrismaUnitOfWork implements UnitOfWork {
  constructor(private readonly db: PrismaClient) {}

  async run<T>(
    work: (repos: TransactionalRepositories) => Promise<T>,
  ): Promise<T> {
    return this.db.$transaction(async (tx) => {
      const repos: TransactionalRepositories = {
        conversations: new PrismaConversationRepository(tx),
        messages: new PrismaMessageRepository(tx),
      };

      return work(repos);
    });
  }
}
