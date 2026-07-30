export type ConversationStatus = 'active' | 'archived';

export interface Conversation {
  id: string;
  sessionId: string;
  title: string;
  summary: string | null;
  status: ConversationStatus;
  messageCount: number;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationPreview {
  id: string;
  title: string;
  summary: string | null;
  status: ConversationStatus;
  messageCount: number;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationIdentifier {
  conversationId: string;
  sessionId: string;
}
