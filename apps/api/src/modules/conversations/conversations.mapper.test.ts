import { describe, expect, it } from 'vitest';
import type { UIMessage } from 'ai';

import {
  mapTranscriptToMessageRecords,
  toMessageContract,
} from './conversations.mapper.js';

function assistantToolMessage(output: unknown): UIMessage {
  return {
    id: 'assistant-1',
    role: 'assistant',
    parts: [
      {
        type: 'tool-route_product_request',
        state: 'output-available',
        toolCallId: 'call-1',
        output,
      },
    ],
  } as unknown as UIMessage;
}

function assistantMultiToolMessage(outputs: unknown[]): UIMessage {
  return {
    id: 'assistant-1',
    role: 'assistant',
    parts: outputs.map((output, index) => ({
      type: 'tool-route_product_request',
      state: 'output-available',
      toolCallId: `call-${index + 1}`,
      output,
    })),
  } as unknown as UIMessage;
}

const userMessage: UIMessage = {
  id: 'user-1',
  role: 'user',
  parts: [{ type: 'text', text: 'looking for something' }],
};

describe('mapTranscriptToMessageRecords -- malformed tool output', () => {
  it('does not throw and attaches no widget when products is missing', () => {
    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [userMessage, assistantToolMessage({ kind: 'request' })],
    });

    expect(records[1]?.widget).toBeNull();
  });

  it('does not throw and attaches no widget when a product is missing price', () => {
    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [
        userMessage,
        assistantToolMessage({
          kind: 'request',
          products: [
            {
              id: 1,
              title: 'Thing',
              description: 'A thing',
              category: 'stuff',
              thumbnail: 'x.png',
              brand: null,
              rating: null,
            },
          ],
        }),
      ],
    });

    expect(records[1]?.widget).toBeNull();
  });

  it('does not throw and attaches no widget when products is not an array', () => {
    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [
        userMessage,
        assistantToolMessage({ kind: 'request', products: 'not-an-array' }),
      ],
    });

    expect(records[1]?.widget).toBeNull();
  });

  it('does not throw and attaches no widget when the tool output is null', () => {
    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [userMessage, assistantToolMessage(null)],
    });

    expect(records[1]?.widget).toBeNull();
  });
});

describe('mapTranscriptToMessageRecords -- multiple tool calls in one turn (E4-T5/E4-T6/E4-T11)', () => {
  it('merges a fetch-then-sort pair (same products, reordered) into one group, keeping the sorted order', () => {
    const unsortedProduct = {
      id: 1,
      title: 'Expensive Laptop',
      description: 'x',
      category: 'laptops',
      price: 1999,
      thumbnail: 'x.png',
      brand: null,
      rating: null,
    };
    const sortedFirstProduct = {
      id: 2,
      title: 'Cheap Laptop',
      description: 'x',
      category: 'laptops',
      price: 999,
      thumbnail: 'y.png',
      brand: null,
      rating: null,
    };

    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [
        userMessage,
        assistantMultiToolMessage([
          { kind: 'request', products: [unsortedProduct, sortedFirstProduct] },
          { kind: 'request', products: [sortedFirstProduct, unsortedProduct] },
        ]),
      ],
    });

    expect(records[1]?.widget?.groups).toHaveLength(1);
    expect(records[1]?.widget?.groups[0]?.products).toEqual([
      sortedFirstProduct,
      unsortedProduct,
    ]);
  });

  it('keeps both needs as separate groups instead of hiding one (real user-reported bug: "shoes and shirts" only rendered one group)', () => {
    const shoe = {
      id: 4,
      title: 'Green Shoe',
      description: 'x',
      category: 'womens-shoes',
      price: 49,
      thumbnail: 'z.png',
      brand: null,
      rating: null,
    };
    const shirt = {
      id: 3,
      title: 'Blue Shirt',
      description: 'x',
      category: 'mens-shirts',
      price: 29,
      thumbnail: 'x.png',
      brand: null,
      rating: null,
    };

    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [
        userMessage,
        assistantMultiToolMessage([
          { kind: 'request', products: [shoe] },
          { kind: 'request', products: [shirt] },
        ]),
      ],
    });

    expect(records[1]?.widget?.groups).toHaveLength(2);
    expect(records[1]?.widget?.groups[0]?.products).toEqual([shoe]);
    expect(records[1]?.widget?.groups[1]?.products).toEqual([shirt]);
  });

  it('keeps a real result as its own group when a later, different need finds nothing (does not hide the shirts behind an empty boots group)', () => {
    const shirt = {
      id: 3,
      title: 'Blue Shirt',
      description: 'x',
      category: 'mens-shirts',
      price: 29,
      thumbnail: 'x.png',
      brand: null,
      rating: null,
    };

    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [
        userMessage,
        assistantMultiToolMessage([
          { kind: 'request', products: [shirt] },
          { kind: 'request', products: [] },
        ]),
      ],
    });

    expect(records[1]?.widget?.groups).toHaveLength(2);
    expect(records[1]?.widget?.groups[0]?.products).toEqual([shirt]);
    expect(records[1]?.widget?.groups[1]?.products).toEqual([]);
  });

  it('keeps every call as its own (empty) group when every call in the turn was empty', () => {
    const records = mapTranscriptToMessageRecords({
      conversationId: 'c1',
      sessionId: 's1',
      messages: [
        userMessage,
        assistantMultiToolMessage([
          { kind: 'request', products: [] },
          { kind: 'request', products: [] },
        ]),
      ],
    });

    expect(records[1]?.widget?.groups).toHaveLength(2);
    expect(records[1]?.widget?.groups[0]?.products).toEqual([]);
    expect(records[1]?.widget?.groups[1]?.products).toEqual([]);
  });
});

describe('toMessageContract -- malformed persisted widget', () => {
  it('does not throw and normalizes a malformed stored widget to null', () => {
    const contract = toMessageContract({
      id: 'm1',
      conversationId: 'c1',
      role: 'assistant',
      content: 'hi',
      widget: { kind: 'product-results', title: 'x', groups: 'not-an-array' },
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(contract.widget).toBeNull();
  });

  it('does not throw when the stored widget is null', () => {
    const contract = toMessageContract({
      id: 'm1',
      conversationId: 'c1',
      role: 'assistant',
      content: 'hi',
      widget: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    expect(contract.widget).toBeNull();
  });
});
