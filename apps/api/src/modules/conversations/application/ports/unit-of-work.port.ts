import type { ConversationRepository } from './conversation-repository.port.js';
import type { MessageRepository } from './message-repository.port.js';

/**
 * E12-T1 (design-patterns.md §5): the use case declares the atomic boundary;
 * only the infrastructure adapter (PrismaUnitOfWork, E12-T2) knows it is a
 * Prisma interactive transaction. Repositories obtained inside `run()` are
 * transaction-scoped -- never mix a transactional repo with a
 * non-transactional one in the same boundary. Nested `run()` calls are
 * forbidden.
 */
export interface TransactionalRepositories {
  conversations: ConversationRepository;
  messages: MessageRepository;
}

export interface UnitOfWork {
  run<T>(work: (repos: TransactionalRepositories) => Promise<T>): Promise<T>;
}

export const UNIT_OF_WORK = Symbol('UnitOfWork');
