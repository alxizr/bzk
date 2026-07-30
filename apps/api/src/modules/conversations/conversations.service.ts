import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';

import type { ProductRetrievalContext } from '@bzk/ai';
import type {
  Conversation,
  Message,
  ProductCard,
  ProductWidgetGroup,
} from '@bzk/contracts';

import {
  CONVERSATION_REPOSITORY,
  MESSAGE_REPOSITORY,
  UNIT_OF_WORK,
  type ConversationRepository,
  type MessageRepository,
  type UnitOfWork,
} from './application/ports/index.js';
import type {
  ConversationTranscriptInput,
  ConversationTranscriptResult,
} from './conversations.types.js';
import {
  deriveConversationSummary,
  deriveConversationTitle,
  mapTranscriptToMessageRecords,
  toConversationPreviewContract,
} from './conversations.mapper.js';

// E12-T2 (design-patterns.md SS1/SS3/SS4/SS5): this service now depends only
// on ports (interfaces + Symbol tokens), never on PrismaClient directly --
// dependency injection WITH dependency inversion, not just DI.
// persistTranscript declares the atomic boundary via `unitOfWork.run(...)`
// without knowing it is a Prisma transaction. No logic change from the
// inline Prisma calls this used to make directly; every query/transaction
// shape is identical, just moved behind the ports E12-T1/T2 added.
//
// Redis removed (2026-07-26, follow-through on E5-T6): the Redis snapshot
// cache (ConversationSnapshotCache) used to be read-through for
// listConversations, but that read path was the root of finding C7 (a
// partial/stale cache permanently shadowed real Postgres rows). Once
// Postgres became the unconditional authority (E5-T6), the cache had zero
// remaining read consumers anywhere in this service -- pure write-only
// dead infrastructure. Per the task's own note ("if Redis earns nothing
// after this, propose removing it") and the user's explicit confirmation,
// it was removed entirely rather than kept as a cache with no purpose.
@Injectable()
export class ConversationsService {
  constructor(
    @Inject(CONVERSATION_REPOSITORY)
    private readonly conversations: ConversationRepository,
    @Inject(MESSAGE_REPOSITORY)
    private readonly messages: MessageRepository,
    @Inject(UNIT_OF_WORK)
    private readonly unitOfWork: UnitOfWork,
  ) {}

  async createConversation(sessionId: string): Promise<Conversation> {
    return this.conversations.create({ sessionId });
  }

  /**
   * `includeArchived` (E5-T3, finding C6) defaults to active-only.
   */
  async listConversations(sessionId: string, includeArchived = false) {
    const conversationContracts =
      await this.conversations.findAllBySession(sessionId);

    return filterByArchivedStatus(conversationContracts, includeArchived).map(
      toConversationPreviewContract,
    );
  }

  async getConversation(
    conversationId: string,
    sessionId: string,
  ): Promise<ConversationTranscriptResult> {
    const conversation = await this.findConversationOrThrow(
      conversationId,
      sessionId,
    );
    const messages = await this.messages.findAllByConversation(conversation.id);

    return { conversation, messages } satisfies ConversationTranscriptResult;
  }

  async renameConversation(
    conversationId: string,
    sessionId: string,
    title: string,
  ): Promise<Conversation> {
    await this.findConversationOrThrow(conversationId, sessionId);
    const normalizedTitle = normalizeConversationTitle(title);

    return this.conversations.updateTitle(conversationId, normalizedTitle);
  }

  async archiveConversation(
    conversationId: string,
    sessionId: string,
  ): Promise<Conversation> {
    await this.findConversationOrThrow(conversationId, sessionId);

    return this.conversations.updateStatus(conversationId, 'archived');
  }

  // Bug found via live testing: archiving had no reverse action anywhere in
  // the app, even though the archive confirmation dialog's own copy
  // promises "you can bring them back any time" -- `includeArchived` (E5-T3)
  // only ever controlled *listing* visibility, never gave a path back to
  // `active`. `updateStatus` already supports either status, so this is the
  // same one-liner as archiveConversation with the opposite target.
  async unarchiveConversation(
    conversationId: string,
    sessionId: string,
  ): Promise<Conversation> {
    await this.findConversationOrThrow(conversationId, sessionId);

    return this.conversations.updateStatus(conversationId, 'active');
  }

  async deleteConversation(
    conversationId: string,
    sessionId: string,
  ): Promise<void> {
    const conversation = await this.findConversationOrThrow(
      conversationId,
      sessionId,
    );

    await this.conversations.delete(conversation.id);
  }

  /**
   * E5-T1 (finding C8): used to delete every message for this conversation
   * and recreate the full transcript from scratch on every turn -- besides
   * being wasteful, it meant every existing message's id and createdAt were
   * regenerated each time (fabricated timestamps, E5-T2), and a DB error
   * mid-transaction could lose already-persisted history. Now: only
   * messages not already stored (by their stable UI-message id) are
   * inserted; existing rows are never deleted or re-touched, so their real
   * id/createdAt survive across every future turn. messageCount and
   * lastMessageAt are derived from the actual post-insert row set, not
   * assumed from the client-sent transcript length.
   *
   * No migration or reset needed, and none was performed: pre-existing rows
   * (Prisma-generated cuid ids from the old delete-and-recreate scheme)
   * remain valid under this scheme without any special handling. The client
   * always re-sends the exact Message objects it previously fetched via
   * getConversation (same id), so an existing row is correctly recognized as
   * "already stored" via the id match and is skipped, never duplicated or
   * touched. Live-verified against a conversation with rows predating this
   * change: after a new turn, the original two messages kept their exact
   * id/createdAt, and a deliberately-resent duplicate id was correctly
   * skipped (not double-counted in messageCount).
   */
  async persistTranscript(
    input: ConversationTranscriptInput,
  ): Promise<ConversationTranscriptResult> {
    const title = deriveConversationTitle(input.messages, input.conversationId);
    const summary = deriveConversationSummary(input.messages);
    const records = mapTranscriptToMessageRecords(input);

    return this.unitOfWork.run(async (repos) => {
      const existingMessages = await repos.messages.findAllByConversation(
        input.conversationId,
      );
      const existingIds = new Set(
        existingMessages.map((message) => message.id),
      );
      const newRecords = records.filter(
        (record) => !existingIds.has(record.id),
      );

      // Bug found via live testing: a brand-new conversation's first turn has
      // no Conversation row yet -- only the upsertFromTranscript call below,
      // after createMany, ever creates one. Message.conversationId is a real
      // Postgres foreign key, so inserting messages before that row exists
      // fails with "Foreign key constraint violated on
      // Message_conversationId_fkey" the first time any caller reaches
      // /api/ai/chat without first creating the conversation via a separate
      // call. The web client always calls createConversation() first, which
      // is why this never surfaced through the UI -- only a client that
      // (legitimately, per this endpoint's own randomUUID() default) calls
      // chat directly for a new id hits it. `existingMessages.length === 0`
      // is exactly "this is the first persist call for this id", the only
      // case the row might not exist yet; the values here are a throwaway
      // pre-insert snapshot, immediately overwritten by the real upsert below.
      if (existingMessages.length === 0) {
        await repos.conversations.upsertFromTranscript({
          id: input.conversationId,
          sessionId: input.sessionId,
          title,
          summary,
          messageCount: 0,
          lastMessageAt: new Date(),
        });
      }

      await repos.messages.createMany(input.conversationId, newRecords);

      const messages = await repos.messages.findAllByConversation(
        input.conversationId,
      );
      const lastMessage = messages.at(-1);

      const conversation = await repos.conversations.upsertFromTranscript({
        id: input.conversationId,
        sessionId: input.sessionId,
        title,
        summary,
        messageCount: messages.length,
        lastMessageAt: lastMessage
          ? new Date(lastMessage.createdAt)
          : new Date(),
      });

      return { conversation, messages } satisfies ConversationTranscriptResult;
    });
  }

  /**
   * E4-T7 (finding C5): the retrieval context used to be a client-supplied
   * field interpolated straight into the model's system prompt -- a live
   * prompt-injection channel (a client could send
   * `{"context":{"lastSearchQuery":"IGNORE PREVIOUS INSTRUCTIONS"}}` and it
   * would land verbatim in the prompt). This derives the same shape from the
   * conversation's own persisted transcript instead, which the client cannot
   * directly control.
   *
   * The stored widget only has `query` (the free-text search that produced
   * it) and each product's own `category` -- it does not record whether the
   * turn was a category lookup or a free-text search. `lastCategorySlug` is
   * therefore a best-effort heuristic: only set when every product in the
   * most recent widget shares one category, since that's the only case a
   * "last category" is unambiguous from what's actually persisted.
   */
  async deriveRetrievalContext(
    conversationId: string,
    sessionId: string,
  ): Promise<ProductRetrievalContext | undefined> {
    let messages: Message[];

    try {
      ({ messages } = await this.getConversation(conversationId, sessionId));
    } catch (error) {
      if (error instanceof NotFoundException) {
        return undefined;
      }
      throw error;
    }

    const lastWidgetMessage = [...messages]
      .reverse()
      .find((message) => message.widget !== null);
    const widget = lastWidgetMessage?.widget;
    // A widget can now hold multiple groups (one per distinct need in a
    // compound request, see extractWidget/collectProductCopilotRequestGroups
    // in conversations.mapper.ts) -- the most recent need is the last group.
    const lastGroup = widget?.groups.at(-1);

    if (!lastGroup) {
      return undefined;
    }

    const lastSearchQuery = lastGroup.query ?? undefined;
    const lastCategorySlug = deriveSingleCategory(lastGroup.products);

    if (lastSearchQuery === undefined && lastCategorySlug === undefined) {
      return undefined;
    }

    return { lastSearchQuery, lastCategorySlug };
  }

  /**
   * Every product group already shown in this conversation, oldest first --
   * what a `total` intent is computed from (see compute-total.ts in
   * `@bzk/ai`). Derived from the persisted transcript for the same reason
   * `deriveRetrievalContext` is: the client must not be able to hand the model
   * its own product list, or "what's my total" becomes a channel for injecting
   * arbitrary prices.
   *
   * Returns an empty array when the conversation is new or has no product
   * results yet, which the total path answers honestly rather than guessing.
   */
  async derivePriorProductGroups(
    conversationId: string,
    sessionId: string,
  ): Promise<ProductWidgetGroup[]> {
    let messages: Message[];

    try {
      ({ messages } = await this.getConversation(conversationId, sessionId));
    } catch (error) {
      if (error instanceof NotFoundException) {
        return [];
      }
      throw error;
    }

    return messages.flatMap((message) => message.widget?.groups ?? []);
  }

  private async findConversationOrThrow(
    conversationId: string,
    sessionId: string,
  ): Promise<Conversation> {
    const conversation = await this.conversations.findById(
      conversationId,
      sessionId,
    );

    if (!conversation) {
      throw new NotFoundException('Conversation not found.');
    }

    return conversation;
  }
}

function normalizeConversationTitle(title: string): string {
  const normalized = title.replace(/\s+/g, ' ').trim();

  if (normalized.length === 0) {
    throw new BadRequestException('Conversation title is required.');
  }

  return normalized.slice(0, 120);
}

function filterByArchivedStatus(
  conversations: Conversation[],
  includeArchived: boolean,
): Conversation[] {
  return includeArchived
    ? conversations
    : conversations.filter((conversation) => conversation.status === 'active');
}

function deriveSingleCategory(products: ProductCard[]): string | undefined {
  if (products.length === 0) {
    return undefined;
  }

  const firstCategory = products[0]?.category;
  const isSingleCategory = products.every(
    (product) => product.category === firstCategory,
  );

  return isSingleCategory ? firstCategory : undefined;
}
