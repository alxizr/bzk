import type { Conversation } from '@bzk/contracts';

/**
 * E12-T1 (design-patterns.md §4): declared by the application layer that
 * needs it, implemented by an infrastructure adapter (Prisma) that depends
 * inward on this interface -- never the reverse. Takes and returns domain
 * types only; no Prisma type crosses this boundary. Session scoping is part
 * of every signature that resolves a single conversation, so ownership
 * cannot be forgotten by a caller (see finding H12).
 */
export interface ConversationRepository {
  findById(id: string, sessionId: string): Promise<Conversation | null>;
  findAllBySession(sessionId: string): Promise<Conversation[]>;
  create(input: { sessionId: string }): Promise<Conversation>;
  updateTitle(id: string, title: string): Promise<Conversation>;
  updateStatus(
    id: string,
    status: Conversation['status'],
  ): Promise<Conversation>;
  upsertFromTranscript(input: {
    id: string;
    sessionId: string;
    title: string;
    summary: string | null;
    messageCount: number;
    lastMessageAt: Date;
  }): Promise<Conversation>;
  delete(id: string): Promise<void>;
}

export const CONVERSATION_REPOSITORY = Symbol('ConversationRepository');
