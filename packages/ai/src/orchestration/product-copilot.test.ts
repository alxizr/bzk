import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildProductCopilotSystemPrompt,
  createProductCopilotStream,
  executeProductIntent,
  PRODUCT_COPILOT_STEP_LIMIT,
} from './index.js';

const catalog = {
  getProducts: vi.fn(),
  searchProducts: vi.fn(),
  getProductsByCategory: vi.fn(),
  getProductById: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('product copilot orchestration', () => {
  it('bounds the tool loop to at most ten tool calls and one answer (E4-T5, raised per user request)', () => {
    expect(PRODUCT_COPILOT_STEP_LIMIT).toBe(11);
  });

  it('instructs the model to translate budget language into price bounds (E4-T2)', () => {
    const prompt = buildProductCopilotSystemPrompt();
    expect(prompt).toContain('translate it into the priceMin/priceMax fields');
    expect(prompt).toContain(
      'ask the user for a number instead of guessing one',
    );
  });

  it('instructs the model to decompose compound requests into up to ten tool calls', () => {
    const prompt = buildProductCopilotSystemPrompt();
    expect(prompt).toContain('call the tool once per distinct need');
    expect(prompt).toContain('Call the tool at most 10 times per turn');
  });

  it('instructs the model to reduce requests to a core noun and retry the closest category on zero results', () => {
    const prompt = buildProductCopilotSystemPrompt();
    expect(prompt).toContain('Reduce each need to its core product noun');
    expect(prompt).toContain('use your next tool call to retry that same need');
  });

  // The clarify-loop, item-type-mismatch, and unqueried-need-honesty fixes
  // that used to have individual tests here are now covered by
  // evals/live-findings.test.ts, which checks every real live-testing
  // finding (not just these three) against the prompt in one place -- see
  // evals/live-findings.corpus.ts to add a new one.

  it('makes the model aware of the real API constraints instead of assuming a generic search engine', () => {
    const prompt = buildProductCopilotSystemPrompt();
    expect(prompt).toContain(
      'has no concept of size, color matching, occasion, or budget as filters',
    );
  });

  it('bounds and single-lines a context value before interpolation (E6-T3, finding C5)', () => {
    const hugeMultilineQuery = `${'a'.repeat(10_000)}\nline two\nline three`;

    const prompt = buildProductCopilotSystemPrompt({
      lastSearchQuery: hugeMultilineQuery,
      lastCategorySlug: `laptops\nwith a newline`,
    });

    const searchLine = prompt
      .split('\n')
      .find((line) => line.startsWith('Last search query in context:'));
    const categoryLine = prompt
      .split('\n')
      .find((line) => line.startsWith('Last category in context:'));

    expect(searchLine).toBeDefined();
    expect(searchLine).not.toContain('line two');
    expect(searchLine!.length).toBeLessThan(250);

    expect(categoryLine).toBe(
      'Last category in context: laptops with a newline',
    );
  });

  it('grounds category choice in the real slug list when provided', () => {
    const prompt = buildProductCopilotSystemPrompt({}, [
      'laptops',
      'smartphones',
    ]);
    expect(prompt).toContain(
      'Valid category slugs for the "category" intent are exactly: laptops, smartphones',
    );
  });

  it('omits the category constraint when no slugs are available', () => {
    const prompt = buildProductCopilotSystemPrompt({}, []);
    expect(prompt).not.toContain('Valid category slugs');

    const promptWithoutArg = buildProductCopilotSystemPrompt({});
    expect(promptWithoutArg).not.toContain('Valid category slugs');
  });

  it('executes intents through the retrieval policy and sorts search results', async () => {
    catalog.searchProducts.mockResolvedValueOnce({
      products: [
        {
          id: 1,
          title: 'Wireless Mouse',
          description: 'Compact mouse',
          category: 'electronics',
          price: 45,
          thumbnail: 'mouse.png',
          brand: 'A',
          rating: 4.1,
        },
        {
          id: 2,
          title: 'Wireless Headphones',
          description: 'Noise cancelling',
          category: 'electronics',
          price: 120,
          thumbnail: 'headphones.png',
          brand: 'B',
          rating: 4.8,
        },
      ],
      total: 2,
      skip: 0,
      limit: 12,
    });

    await expect(
      executeProductIntent({
        intent: {
          kind: 'sort',
          target: 'search',
          sortBy: 'price',
          order: 'desc',
        },
        catalog,
        context: { lastSearchQuery: 'wireless' },
      }),
    ).resolves.toMatchObject({
      kind: 'request',
      total: 2,
      products: [
        { id: 2, price: 120 },
        { id: 1, price: 45 },
      ],
      assistantGuidance: expect.stringContaining('search: wireless'),
    });

    expect(catalog.searchProducts).toHaveBeenCalledWith(
      'wireless',
      expect.objectContaining({ limit: 12, skip: 0 }),
    );
  });

  it('ranks by model-judged relevance instead of calling DummyJSON search when a catalog cache is available', async () => {
    const belt = {
      id: 1,
      title: 'Brown Leather Belt',
      description: 'A genuine leather belt.',
      category: 'mens-accessories',
      price: 25,
      thumbnail: 'belt.png',
      brand: 'A',
      rating: 4.2,
    };
    const scoreRelevance = vi.fn().mockResolvedValue(new Map([[1, 0.9]]));

    const result = await executeProductIntent({
      intent: { kind: 'search', query: 'belt' },
      catalog,
      semanticSearch: {
        catalog: [belt],
        scoreRelevance,
      },
    });

    expect(scoreRelevance).toHaveBeenCalledWith('belt', [belt]);
    expect(catalog.searchProducts).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      kind: 'request',
      products: [{ id: 1, title: 'Brown Leather Belt' }],
    });
  });

  // Bug found live-testing: after "I am a man" earlier in the conversation,
  // a later "I want a new watch" request correctly chose the real
  // "mens-watches" slug, yet the widget still contained women's watches --
  // semantic category ranking scored the humanized category NAME as free
  // text against the whole catalog, so a women's watch (still semantically
  // "a watch") could rank highly even though it is the wrong category. Since
  // categorySlug is grounded against real DummyJSON slugs before the model
  // can choose it, an exact category filter is both correct and simpler.
  it('filters to exact category matches directly, with no model call, when the catalog has real members of that category', async () => {
    const mensWatch = {
      id: 93,
      title: 'Brown Leather Belt Watch',
      description: 'A leather watch.',
      category: 'mens-watches',
      price: 89.99,
      thumbnail: 'watch.png',
      brand: 'A',
      rating: 4.2,
    };
    const womensWatch = {
      id: 192,
      title: 'Rolex Datejust Women',
      description: "A women's watch.",
      category: 'womens-watches',
      price: 10999.99,
      thumbnail: 'watch2.png',
      brand: 'Rolex',
      rating: 2.86,
    };
    const scoreRelevance = vi.fn();

    const result = await executeProductIntent({
      intent: { kind: 'category', category: 'mens-watches' },
      catalog,
      semanticSearch: {
        catalog: [mensWatch, womensWatch],
        scoreRelevance,
      },
    });

    expect(scoreRelevance).not.toHaveBeenCalled();
    expect(catalog.getProductsByCategory).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      kind: 'request',
      products: [{ id: 93, title: 'Brown Leather Belt Watch' }],
    });
  });

  it('ranks the humanized category name as free text when no product carries that exact category (e.g. a guessed slug)', async () => {
    const shirt = {
      id: 2,
      title: 'Blue Shirt',
      description: 'A shirt.',
      category: 'mens-shirts',
      price: 20,
      thumbnail: 'shirt.png',
      brand: 'A',
      rating: 4.0,
    };
    const scoreRelevance = vi.fn().mockResolvedValue(new Map([[2, 0.9]]));

    await executeProductIntent({
      intent: { kind: 'category', category: 'shirts' },
      catalog,
      semanticSearch: {
        catalog: [shirt],
        scoreRelevance,
      },
    });

    expect(scoreRelevance).toHaveBeenCalledWith('shirts', [shirt]);
    expect(catalog.getProductsByCategory).not.toHaveBeenCalled();
  });

  it('falls back to keyword category search when semantic ranking finds nothing for a category', async () => {
    // Found live-testing a 40-conversation keyword-vs-semantic batch: a
    // generic category term ("electronics", not a real DummyJSON slug)
    // scored below MIN_RELEVANCE_SCORE against every product, so semantic
    // mode returned zero matches with no recovery -- unlike keyword mode's
    // existing empty-category retry-as-search fallback (E4-T4).
    const scoreRelevance = vi.fn().mockResolvedValue(new Map());
    catalog.getProductsByCategory.mockResolvedValueOnce({
      products: [
        {
          id: 9,
          title: 'Wireless Charger',
          description: 'Fast charging pad.',
          category: 'mobile-accessories',
          price: 19,
          thumbnail: 'charger.png',
          brand: 'A',
          rating: 4.1,
        },
      ],
      total: 1,
      skip: 0,
      limit: 12,
    });

    const result = await executeProductIntent({
      intent: { kind: 'category', category: 'electronics' },
      catalog,
      semanticSearch: {
        // No candidate scores above the relevance floor for "electronics" --
        // the ranker returns nothing.
        catalog: [
          {
            id: 2,
            title: 'Blue Shirt',
            description: 'A shirt.',
            category: 'mens-shirts',
            price: 20,
            thumbnail: 'shirt.png',
            brand: 'A',
            rating: 4.0,
          },
        ],
        scoreRelevance,
      },
    });

    expect(scoreRelevance).toHaveBeenCalledWith(
      'electronics',
      expect.any(Array),
    );
    expect(catalog.getProductsByCategory).toHaveBeenCalledWith(
      'electronics',
      expect.objectContaining({ limit: 12, skip: 0 }),
    );
    expect(result).toMatchObject({
      kind: 'request',
      products: [{ id: 9, title: 'Wireless Charger' }],
    });
  });

  // The structural half of the totaling fix: a 'total' intent must never reach
  // DummyJSON, and the arithmetic must come from code, not the model.
  it('computes a total from prior product groups without calling the catalog', async () => {
    const result = await executeProductIntent({
      intent: { kind: 'total' },
      catalog,
      priorProductGroups: [
        {
          query: 'shirt',
          products: [
            {
              id: 1,
              title: 'Blue Shirt',
              description: 'A shirt.',
              category: 'mens-shirts',
              price: 19.99,
              thumbnail: 'shirt.png',
              brand: null,
              rating: null,
            },
          ],
        },
        {
          query: 'belt',
          products: [
            {
              id: 2,
              title: 'Leather Belt',
              description: 'A belt.',
              category: 'mens-accessories',
              price: 30.01,
              thumbnail: 'belt.png',
              brand: null,
              rating: null,
            },
          ],
        },
      ],
    });

    expect(catalog.searchProducts).not.toHaveBeenCalled();
    expect(catalog.getProducts).not.toHaveBeenCalled();
    expect(catalog.getProductsByCategory).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      kind: 'total',
      total: 50,
      lineItems: [
        { need: 'shirt', title: 'Blue Shirt', price: 19.99 },
        { need: 'belt', title: 'Leather Belt', price: 30.01 },
      ],
    });
  });

  it('answers a total honestly when nothing has been shown yet', async () => {
    const result = await executeProductIntent({
      intent: { kind: 'total' },
      catalog,
    });

    expect(result).toMatchObject({ kind: 'total', total: 0, lineItems: [] });
    expect(
      (result as { assistantGuidance: string }).assistantGuidance,
    ).toContain('nothing to total');
  });

  it('falls back to DummyJSON literal search when no catalog embedding cache is available', async () => {
    catalog.searchProducts.mockResolvedValueOnce({
      products: [
        {
          id: 3,
          title: 'Literal Match',
          description: 'From the catalog search endpoint.',
          category: 'misc',
          price: 10,
          thumbnail: 'thumb.png',
          brand: null,
          rating: null,
        },
      ],
      total: 1,
      skip: 0,
      limit: 12,
    });

    const result = await executeProductIntent({
      intent: { kind: 'search', query: 'anything' },
      catalog,
      semanticSearch: undefined,
    });

    expect(catalog.searchProducts).toHaveBeenCalledTimes(1);
    // The turn still succeeds -- results come from the catalog endpoint rather
    // than failing outright just because embeddings were unavailable.
    expect(result).toMatchObject({
      kind: 'request',
      products: [{ id: 3, title: 'Literal Match' }],
    });
  });

  it('never applies semantic ranking to a single-item lookup (an exact id fetch)', async () => {
    catalog.getProductById.mockResolvedValueOnce({
      id: 42,
      title: 'iPhone 15 Pro',
      description: 'A phone.',
      category: 'smartphones',
      price: 999,
      discountPercentage: 0,
      rating: 4.9,
      stock: 10,
      brand: 'Apple',
      sku: 'sku',
      weight: 1,
      dimensions: null,
      warrantyInformation: null,
      shippingInformation: null,
      availabilityStatus: null,
      tags: [],
      images: [],
      thumbnail: 'phone.png',
    });
    const scoreRelevance = vi.fn();

    const result = await executeProductIntent({
      intent: { kind: 'single-item', productId: 42 },
      catalog,
      semanticSearch: { catalog: [], scoreRelevance },
    });

    expect(scoreRelevance).not.toHaveBeenCalled();
    expect(catalog.getProductById).toHaveBeenCalledWith(42);
    expect(result).toMatchObject({
      kind: 'request',
      products: [{ id: 42, title: 'iPhone 15 Pro' }],
    });
  });

  it('filters search results to the requested price range (priceMax)', async () => {
    catalog.searchProducts.mockResolvedValueOnce({
      products: [
        {
          id: 1,
          title: 'Budget Mouse',
          description: 'Cheap mouse',
          category: 'electronics',
          price: 15,
          thumbnail: 'mouse.png',
          brand: 'A',
          rating: 4.1,
        },
        {
          id: 2,
          title: 'Premium Mouse',
          description: 'Expensive mouse',
          category: 'electronics',
          price: 150,
          thumbnail: 'mouse2.png',
          brand: 'B',
          rating: 4.8,
        },
      ],
      total: 2,
      skip: 0,
      limit: 12,
    });

    await expect(
      executeProductIntent({
        intent: { kind: 'search', query: 'mouse', priceMax: 50 },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'request',
      total: 2,
      products: [{ id: 1, title: 'Budget Mouse' }],
      assistantGuidance: expect.stringContaining(
        'within the requested price range',
      ),
    });
  });

  it('tells the model nothing matched when a price filter empties the results', async () => {
    catalog.searchProducts.mockResolvedValueOnce({
      products: [
        {
          id: 1,
          title: 'Premium Mouse',
          description: 'Expensive mouse',
          category: 'electronics',
          price: 150,
          thumbnail: 'mouse.png',
          brand: 'B',
          rating: 4.8,
        },
      ],
      total: 1,
      skip: 0,
      limit: 12,
    });

    await expect(
      executeProductIntent({
        intent: { kind: 'search', query: 'mouse', priceMax: 20 },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'request',
      products: [],
      assistantGuidance: expect.stringContaining(
        'none were within the requested price range',
      ),
    });
  });

  it('applies no price filtering when the intent has no bounds', async () => {
    catalog.searchProducts.mockResolvedValueOnce({
      products: [
        {
          id: 1,
          title: 'Any Mouse',
          description: 'A mouse',
          category: 'electronics',
          price: 999,
          thumbnail: 'mouse.png',
          brand: 'A',
          rating: 4.1,
        },
      ],
      total: 1,
      skip: 0,
      limit: 12,
    });

    await expect(
      executeProductIntent({
        intent: { kind: 'search', query: 'mouse' },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'request',
      products: [{ id: 1, title: 'Any Mouse' }],
    });
  });

  it('falls back to search when a category returns zero products (E4-T4, finding H11)', async () => {
    catalog.getProductsByCategory.mockResolvedValueOnce({
      products: [],
      total: 0,
      skip: 0,
      limit: 12,
    });
    catalog.searchProducts.mockResolvedValueOnce({
      products: [
        {
          id: 5,
          title: "Men's Watch",
          description: 'Classic design',
          category: 'mens-watches',
          price: 89,
          thumbnail: 'watch.png',
          brand: 'A',
          rating: 4.3,
        },
      ],
      total: 1,
      skip: 0,
      limit: 12,
    });

    await expect(
      executeProductIntent({
        intent: { kind: 'category', category: 'mens-watches' },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'request',
      total: 1,
      products: [{ id: 5, title: "Men's Watch" }],
      assistantGuidance: expect.stringContaining(
        'category "mens-watches" had no results',
      ),
    });

    expect(catalog.getProductsByCategory).toHaveBeenCalledWith(
      'mens-watches',
      expect.objectContaining({ limit: 12, skip: 0 }),
    );
    expect(catalog.searchProducts).toHaveBeenCalledWith(
      'mens watches',
      expect.objectContaining({ limit: 12, skip: 0 }),
    );
  });

  it('does not fall back to search when a category returns products', async () => {
    catalog.getProductsByCategory.mockResolvedValueOnce({
      products: [
        {
          id: 6,
          title: 'Laptop Pro',
          description: 'Fast laptop',
          category: 'laptops',
          price: 999,
          thumbnail: 'laptop.png',
          brand: 'B',
          rating: 4.6,
        },
      ],
      total: 1,
      skip: 0,
      limit: 12,
    });

    await expect(
      executeProductIntent({
        intent: { kind: 'category', category: 'laptops' },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'request',
      total: 1,
      products: [{ id: 6, title: 'Laptop Pro' }],
      assistantGuidance: expect.stringContaining('category: laptops'),
    });

    expect(catalog.searchProducts).not.toHaveBeenCalled();
  });

  it('degrades a catalog rejection into speech instead of throwing (E4-T9)', async () => {
    catalog.searchProducts.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(
      executeProductIntent({
        intent: { kind: 'search', query: 'mouse' },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'catalog-unavailable',
      assistantGuidance: expect.stringContaining('temporarily unavailable'),
    });
  });

  it('degrades a rejection from the category-empty search fallback too (E4-T9)', async () => {
    catalog.getProductsByCategory.mockResolvedValueOnce({
      products: [],
      total: 0,
      skip: 0,
      limit: 12,
    });
    catalog.searchProducts.mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(
      executeProductIntent({
        intent: { kind: 'category', category: 'mens-watches' },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'catalog-unavailable',
    });
  });

  it('returns clarification and off-catalog guidance without touching the catalog', async () => {
    await expect(
      executeProductIntent({
        intent: {
          kind: 'clarify',
          question: 'What budget should I use?',
          missingInformation: ['budget'],
        },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'clarify',
      question: 'What budget should I use?',
      missingInformation: ['budget'],
      assistantGuidance: 'Ask the user: What budget should I use?',
    });

    await expect(
      executeProductIntent({
        intent: {
          kind: 'off-catalog',
          requestedThing: 'flight to Tokyo',
          reason: 'travel is outside the catalog',
          suggestion: 'luggage for international trips',
        },
        catalog,
      }),
    ).resolves.toMatchObject({
      kind: 'off-catalog',
      requestedThing: 'flight to Tokyo',
      suggestion: 'luggage for international trips',
      assistantGuidance:
        'Explain that flight to Tokyo is outside the catalog and suggest luggage for international trips.',
    });

    expect(catalog.getProducts).not.toHaveBeenCalled();
    expect(catalog.getProductById).not.toHaveBeenCalled();
  });

  it('builds a tool-driven stream that delegates to the retrieval executor', async () => {
    catalog.searchProducts.mockResolvedValueOnce({
      products: [
        {
          id: 10,
          title: 'Laptop Sleeve',
          description: 'Slim protection',
          category: 'laptops',
          price: 25,
          thumbnail: 'sleeve.png',
          brand: 'CaseCo',
          rating: 4.2,
        },
      ],
      total: 1,
      skip: 0,
      limit: 12,
    });

    const streamTextMock = vi
      .fn()
      .mockReturnValue({ stream: new ReadableStream() });

    const result = await createProductCopilotStream(
      {
        model: 'openai/gpt-5.4-mini' as never,
        messages: [],
        catalog,
      },
      { streamText: streamTextMock as never },
    );

    expect(result).toEqual({ stream: expect.any(ReadableStream) });
    expect(streamTextMock).toHaveBeenCalled();

    const call = streamTextMock.mock.calls.at(0);
    expect(call).toBeDefined();

    const options = call?.[0];
    expect(options?.system).toContain('BZK Shopping Copilot');
    expect(options?.tools).toHaveProperty('route_product_request');
    const prepareStep = options?.prepareStep as (input: {
      stepNumber: number;
    }) => unknown;
    expect(prepareStep({ stepNumber: 0 })).toEqual({
      toolChoice: { type: 'tool', toolName: 'route_product_request' },
    });
    expect(prepareStep({ stepNumber: 1 })).toEqual({});
    // E4-T5: step 2 (the third step, now that the budget is 3) must also be
    // unconstrained so a second, model-chosen tool call for a compound
    // request can still be followed by a final prose answer.
    expect(prepareStep({ stepNumber: 2 })).toEqual({});

    const tool = (
      options?.tools as Record<
        string,
        { execute: (input: unknown) => Promise<unknown> }
      >
    )['route_product_request']!;

    await expect(
      tool.execute({ kind: 'search', query: 'laptop sleeve' }),
    ).resolves.toMatchObject({
      kind: 'request',
      products: [{ id: 10, title: 'Laptop Sleeve' }],
    });
  });
});
