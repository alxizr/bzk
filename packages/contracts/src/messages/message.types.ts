import type { ProductWidgetGroup } from '../products/index.js';

export type MessageRole = 'system' | 'user' | 'assistant' | 'tool';

export type MessageWidgetKind = 'product-results';

export interface ProductWidget {
  kind: MessageWidgetKind;
  title: string;
  groups: ProductWidgetGroup[];
}

export type MessageWidget = ProductWidget;

export interface Message {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  widget: MessageWidget | null;
  createdAt: string;
  updatedAt: string;
}

export interface MessageInput {
  conversationId: string;
  role: Extract<MessageRole, 'user' | 'assistant' | 'tool'>;
  content: string;
  widget?: MessageWidget | null;
}
