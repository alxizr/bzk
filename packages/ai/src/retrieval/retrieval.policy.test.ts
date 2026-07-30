import { describe, expect, it } from 'vitest';

import {
  DEFAULT_DUMMYJSON_LIMIT,
  DEFAULT_DUMMYJSON_SELECT_FIELDS,
  resolveProductRetrievalPlan,
} from './index.js';

describe('resolveProductRetrievalPlan', () => {
  it('maps search intents to the DummyJSON search endpoint', () => {
    expect(
      resolveProductRetrievalPlan({
        kind: 'search',
        query: '  wireless   headphones  ',
      }),
    ).toEqual({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'searchProducts',
        endpoint: '/products/search',
        query: {
          q: 'wireless headphones',
          limit: DEFAULT_DUMMYJSON_LIMIT,
          skip: 0,
          select: DEFAULT_DUMMYJSON_SELECT_FIELDS,
        },
      },
    });
  });

  it('maps category intents to the DummyJSON category endpoint', () => {
    expect(
      resolveProductRetrievalPlan({
        kind: 'category',
        category: '  Smart Phones  ',
      }),
    ).toEqual({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'getProductsByCategory',
        endpoint: '/products/category/smart-phones',
        categorySlug: 'smart-phones',
        query: {
          limit: DEFAULT_DUMMYJSON_LIMIT,
          skip: 0,
          select: DEFAULT_DUMMYJSON_SELECT_FIELDS,
        },
      },
    });
  });

  it('maps catalog sorts to the products endpoint with sort query params', () => {
    expect(
      resolveProductRetrievalPlan({
        kind: 'sort',
        target: 'catalog',
        sortBy: 'price',
        order: 'desc',
      }),
    ).toEqual({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'getProducts',
        endpoint: '/products',
        query: {
          limit: DEFAULT_DUMMYJSON_LIMIT,
          skip: 0,
          select: DEFAULT_DUMMYJSON_SELECT_FIELDS,
          sortBy: 'price',
          order: 'desc',
        },
      },
    });
  });

  it('maps search sorts to the search endpoint and keeps the sort for a later step', () => {
    expect(
      resolveProductRetrievalPlan(
        {
          kind: 'sort',
          target: 'search',
          sortBy: 'rating',
          order: 'asc',
        },
        { lastSearchQuery: '  budget speakers  ' },
      ),
    ).toEqual({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'searchProducts',
        endpoint: '/products/search',
        query: {
          q: 'budget speakers',
          limit: DEFAULT_DUMMYJSON_LIMIT,
          skip: 0,
          select: DEFAULT_DUMMYJSON_SELECT_FIELDS,
        },
        postSort: {
          sortBy: 'rating',
          order: 'asc',
        },
      },
    });
  });

  it('asks for missing context when sorting search results without a prior query', () => {
    expect(
      resolveProductRetrievalPlan({
        kind: 'sort',
        target: 'search',
        sortBy: 'title',
        order: 'asc',
      }),
    ).toEqual({
      kind: 'clarify',
      question: 'Which search results should I sort?',
      missingInformation: ['search query'],
    });
  });

  it('maps single item intents to the product endpoint when an id is present', () => {
    expect(
      resolveProductRetrievalPlan({ kind: 'single-item', productId: 42 }),
    ).toEqual({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'getProductById',
        endpoint: '/products/42',
        productId: 42,
        query: {},
      },
    });
  });

  it('maps single item text queries to the search endpoint with a single-result limit', () => {
    expect(
      resolveProductRetrievalPlan({
        kind: 'single-item',
        productQuery: '  iphone 15 pro  ',
      }),
    ).toEqual({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'searchProducts',
        endpoint: '/products/search',
        query: {
          q: 'iphone 15 pro',
          limit: 1,
          skip: 0,
          select: DEFAULT_DUMMYJSON_SELECT_FIELDS,
        },
      },
    });
  });

  it('passes through clarification and off-catalog intents', () => {
    expect(
      resolveProductRetrievalPlan({
        kind: 'clarify',
        question: 'What budget should I use?',
        missingInformation: ['budget'],
      }),
    ).toEqual({
      kind: 'clarify',
      question: 'What budget should I use?',
      missingInformation: ['budget'],
    });

    expect(
      resolveProductRetrievalPlan({
        kind: 'off-catalog',
        requestedThing: 'flight to Tokyo',
        reason: 'travel is outside the product catalog',
      }),
    ).toEqual({
      kind: 'off-catalog',
      requestedThing: 'flight to Tokyo',
      reason: 'travel is outside the product catalog',
    });
  });
});
