import type { UIMessage } from 'ai';

import type { Conversation, Message, ProductWidget } from '@bzk/contracts';

export interface ConversationRecord {
  id: string;
  sessionId: string;
  title: string;
  summary: string | null;
  status: Conversation['status'];
  messageCount: number;
  lastMessageAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ConversationTranscriptInput {
  conversationId: string;
  sessionId: string;
  messages: UIMessage[];
}

export interface ConversationTranscriptResult {
  conversation: Conversation;
  messages: Message[];
}

export interface ConversationMessageRecord {
  // E5-T1 (finding C8): the UI message's own stable id (SDK-generated for
  // assistant replies via createIdGenerator in ai.controller.ts, or
  // client-generated for user messages), used as the persisted Message.id
  // so re-persisting the same transcript is idempotent -- append-only
  // writes need a stable identity to know what's already stored.
  id: string;
  role: Message['role'];
  content: string;
  widget: ProductWidget | null;
  createdAt: Date;
  updatedAt: Date;
}
