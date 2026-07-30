import { describe, expectTypeOf, it } from 'vitest';

import type {
  ApiErrorResponse,
  ChatResponse,
  Conversation,
  ConversationDetailResponse,
  ConversationIdentifier,
  ConversationListResponse,
  ConversationPreview,
  HealthResponse,
  Message,
  MessageInput,
  ProductCard,
  ProductCollection,
  ProductSearchResponse,
  ReadinessResponse,
} from './index.js';

describe('contracts package', () => {
  it('keeps conversation contracts aligned with the API surface', () => {
    expectTypeOf<Conversation>().toMatchTypeOf<{
      id: string;
      sessionId: string;
      title: string;
      summary: string | null;
      status: 'active' | 'archived';
      messageCount: number;
      lastMessageAt: string | null;
      createdAt: string;
      updatedAt: string;
    }>();

    expectTypeOf<ConversationPreview>().toMatchTypeOf<{
      id: string;
      title: string;
      summary: string | null;
      status: 'active' | 'archived';
      messageCount: number;
      lastMessageAt: string | null;
      createdAt: string;
      updatedAt: string;
    }>();

    expectTypeOf<ConversationIdentifier>().toMatchTypeOf<{
      conversationId: string;
      sessionId: string;
    }>();

    expectTypeOf<ConversationListResponse>().toMatchTypeOf<{
      conversations: ConversationPreview[];
    }>();

    expectTypeOf<ConversationDetailResponse>().toMatchTypeOf<{
      conversation: Conversation;
      messages: Message[];
    }>();
  });

  it('keeps message, product, and response contracts aligned', () => {
    expectTypeOf<Message>().toMatchTypeOf<{
      id: string;
      conversationId: string;
      role: 'system' | 'user' | 'assistant' | 'tool';
      content: string;
      widget: {
        kind: 'product-results';
        title: string;
        groups: Array<{ query: string | null; products: ProductCard[] }>;
      } | null;
      createdAt: string;
      updatedAt: string;
    }>();

    expectTypeOf<MessageInput>().toMatchTypeOf<{
      conversationId: string;
      role: 'user' | 'assistant' | 'tool';
      content: string;
      widget?: Message['widget'] | null;
    }>();

    expectTypeOf<ProductCard>().toMatchTypeOf<{
      id: number;
      title: string;
      description: string;
      category: string;
      price: number;
      thumbnail: string;
      brand: string | null;
      rating: number | null;
    }>();

    expectTypeOf<ProductCollection>().toMatchTypeOf<{
      products: ProductCard[];
      total: number;
      skip: number;
      limit: number;
    }>();

    expectTypeOf<ProductSearchResponse>().toMatchTypeOf<{
      products: ProductCard[];
      total: number;
      skip: number;
      limit: number;
      query: string;
    }>();

    expectTypeOf<ChatResponse>().toMatchTypeOf<{
      conversation: Conversation;
      assistantMessage: Message;
      products: ProductCard[];
    }>();
  });

  it('keeps health and readiness responses stable', () => {
    expectTypeOf<HealthResponse>().toMatchTypeOf<{
      status: 'ok';
      service: string;
      version: string;
      environment: 'development' | 'test' | 'production';
      timestamp: string;
      uptimeMs: number;
    }>();

    expectTypeOf<ReadinessResponse>().toMatchTypeOf<{
      status: 'ready' | 'degraded';
      service: string;
      version: string;
      timestamp: string;
      configuration: 'ok';
      database: 'configured' | 'not-configured' | 'down';
      openai: 'configured' | 'not-configured';
    }>();

    expectTypeOf<ApiErrorResponse>().toMatchTypeOf<{
      status: 'error';
      message: string;
      code?: string;
    }>();
  });
});
