import type { UIMessage } from 'ai';

import {
  productToolRequestOutputSchema,
  productWidgetSchema,
  type Conversation,
  type ConversationPreview,
  type Message,
  type ProductWidget,
  type ProductWidgetGroup,
} from '@bzk/contracts';
import type {
  ConversationMessageRecord,
  ConversationRecord,
  ConversationTranscriptInput,
} from './conversations.types.js';

const PRODUCT_RESULTS_WIDGET_TITLE = 'Product recommendations';

export function deriveConversationTitle(
  messages: UIMessage[],
  conversationId: string,
): string {
  const firstUserMessage = messages.find((message) => message.role === 'user');
  const summary = firstUserMessage ? extractMessageText(firstUserMessage) : '';

  if (summary.length > 0) {
    return truncateTitle(summary);
  }

  return `Conversation ${conversationId.slice(0, 8)}`;
}

export function deriveConversationSummary(
  messages: UIMessage[],
): string | null {
  const firstUserMessage = messages.find((message) => message.role === 'user');
  const lastAssistantMessage = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant');

  const parts: string[] = [];

  if (firstUserMessage) {
    const firstUserText = extractMessageText(firstUserMessage);
    if (firstUserText.length > 0) {
      parts.push(`Asked: ${truncateText(firstUserText, 48)}`);
    }
  }

  if (lastAssistantMessage) {
    const assistantText = extractMessageText(lastAssistantMessage);
    if (assistantText.length > 0) {
      parts.push(`Latest: ${truncateText(assistantText, 72)}`);
    }
  }

  if (parts.length === 0) {
    return null;
  }

  return parts.join(' • ');
}

export function mapTranscriptToMessageRecords(
  input: ConversationTranscriptInput,
): ConversationMessageRecord[] {
  const createdAt = new Date();

  // E5-T1/E5-T2 (finding C8): this only computes a fresh "now" timestamp for
  // records about to be considered for insertion -- ConversationsService
  // filters this list down to messages not already persisted before writing
  // any of them, so an already-stored message is never touched again and
  // keeps its real original createdAt/id. The per-index offset keeps
  // multiple genuinely-new records in the same turn (e.g. a user message
  // and its assistant reply) in stable chronological order.
  return input.messages.map((message, index) => {
    const timestamp = new Date(createdAt.getTime() + index);
    const widget = extractWidget(message, input.messages, index);
    const content = extractMessageText(message);

    return {
      id: message.id,
      role: message.role,
      content,
      widget,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  });
}

export function toConversationContract(
  conversation: ConversationRecord,
): Conversation {
  return {
    id: conversation.id,
    sessionId: conversation.sessionId,
    title: conversation.title,
    summary: conversation.summary,
    status: conversation.status,
    messageCount: conversation.messageCount,
    lastMessageAt: conversation.lastMessageAt?.toISOString() ?? null,
    createdAt: conversation.createdAt.toISOString(),
    updatedAt: conversation.updatedAt.toISOString(),
  };
}

export function toMessageContract(message: {
  id: string;
  conversationId: string;
  role: Message['role'];
  content: string;
  widget: unknown;
  createdAt: Date;
  updatedAt: Date;
}): Message {
  return {
    id: message.id,
    conversationId: message.conversationId,
    role: message.role,
    content: message.content,
    widget: normalizeProductWidget(message.widget),
    createdAt: message.createdAt.toISOString(),
    updatedAt: message.updatedAt.toISOString(),
  };
}

function extractMessageText(message: UIMessage): string {
  return message.parts
    .filter((part) => part.type === 'text')
    .map((part) => part.text)
    .join('')
    .trim();
}

function extractWidget(
  message: UIMessage,
  messages: UIMessage[],
  index: number,
): ProductWidget | null {
  if (message.role !== 'assistant') {
    return null;
  }

  const groups = collectProductCopilotRequestGroups(
    message.parts,
    findPreviousUserText(messages, index),
  );

  if (groups.length === 0) {
    return null;
  }

  return {
    kind: 'product-results',
    title: PRODUCT_RESULTS_WIDGET_TITLE,
    groups,
  };
}

/**
 * E4-T5's decomposition means one turn can make more than one tool call
 * (one per distinct need, e.g. "shoes and shirts"), and E4-T6 found that a
 * fetch-then-sort pair also produces two calls for what is really one need.
 * A user-reported bug ("renders only one group") confirmed that picking a
 * single winning call -- first, or last-non-empty -- always throws away at
 * least one real result whenever more than one call in the turn succeeds.
 * This now returns one group per successful call, in call order, so the UI
 * can render every need's results. Each group's label prefers the tool
 * input's own query/category (e.g. "shoes", "shirts") over the shared
 * previous-user-text fallback, so groups from a compound request are
 * distinguishable from each other.
 */
function collectProductCopilotRequestGroups(
  parts: UIMessage['parts'],
  fallbackQuery: string | null,
): ProductWidgetGroup[] {
  const groups: ProductWidgetGroup[] = [];
  for (const part of parts) {
    const candidate = part as {
      type?: string;
      state?: string;
      toolName?: string;
      input?: unknown;
      output?: unknown;
    };

    const isToolPart =
      candidate.type === 'tool-route_product_request' ||
      (candidate.type === 'tool-result' &&
        candidate.toolName === 'route_product_request');

    if (!isToolPart) {
      continue;
    }

    if (
      candidate.type === 'tool-route_product_request' &&
      candidate.state !== 'output-available'
    ) {
      continue;
    }

    const parsed = productToolRequestOutputSchema.safeParse(candidate.output);
    if (parsed.success) {
      groups.push({
        query: extractToolInputLabel(candidate.input) ?? fallbackQuery,
        products: parsed.data.products,
      });
    }
  }

  return mergeSameProductSetGroups(groups);
}

/**
 * E4-T6's fetch-then-sort case (a category/search call followed by a sort
 * call for the same need) also produces two tool calls, but they are the
 * SAME need refined, not two distinct needs -- the sort call returns the
 * identical product set, just reordered. Showing both as separate groups
 * would duplicate the same products on screen. Merge a group into an
 * earlier one when they share the exact same non-empty set of product ids,
 * keeping the LATER occurrence (the final/sorted state). Empty groups are
 * never merged with anything, so two distinct needs that both legitimately
 * find nothing (e.g. "pants" and "jeans") stay visible as separate groups.
 */
function mergeSameProductSetGroups(
  groups: ProductWidgetGroup[],
): ProductWidgetGroup[] {
  const merged: ProductWidgetGroup[] = [];

  for (const group of groups) {
    const existingIndex = merged.findIndex((candidate) =>
      haveSameProductIds(candidate, group),
    );

    if (existingIndex === -1) {
      merged.push(group);
    } else {
      merged[existingIndex] = group;
    }
  }

  return merged;
}

function haveSameProductIds(
  a: ProductWidgetGroup,
  b: ProductWidgetGroup,
): boolean {
  if (a.products.length === 0 || b.products.length === 0) {
    return false;
  }

  if (a.products.length !== b.products.length) {
    return false;
  }

  const idsA = new Set(a.products.map((product) => product.id));
  return b.products.every((product) => idsA.has(product.id));
}

function extractToolInputLabel(input: unknown): string | null {
  if (typeof input !== 'object' || input === null) {
    return null;
  }

  const candidate = input as { query?: unknown; category?: unknown };

  if (typeof candidate.query === 'string' && candidate.query.length > 0) {
    return candidate.query;
  }

  if (typeof candidate.category === 'string' && candidate.category.length > 0) {
    return candidate.category;
  }

  return null;
}

function findPreviousUserText(
  messages: UIMessage[],
  index: number,
): string | null {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const message = messages[cursor];
    if (!message || message.role !== 'user') {
      continue;
    }

    const text = extractMessageText(message);
    if (text.length > 0) {
      return text;
    }
  }

  return null;
}

function normalizeProductWidget(widget: unknown): ProductWidget | null {
  const parsed = productWidgetSchema.safeParse(widget);
  return parsed.success ? parsed.data : null;
}

export function toConversationPreviewContract(
  conversation: Conversation,
): ConversationPreview {
  return {
    id: conversation.id,
    title: conversation.title,
    summary: conversation.summary,
    status: conversation.status,
    messageCount: conversation.messageCount,
    lastMessageAt: conversation.lastMessageAt,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  };
}

function truncateTitle(title: string): string {
  return truncateText(title, 72);
}

function truncateText(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, ' ').trim();

  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 3)}...`;
}
