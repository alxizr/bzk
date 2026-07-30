import { describe, expect, it, vi } from 'vitest';

import type { ProductCard } from '@bzk/contracts';

import { rankBySemanticSimilarity } from './semantic-search.js';

function makeProduct(overrides: Partial<ProductCard> = {}): ProductCard {
  return {
    id: 1,
    title: 'Product',
    description: 'A product.',
    category: 'misc',
    price: 10,
    thumbnail: 'https://example.com/thumb.jpg',
    brand: null,
    rating: null,
    ...overrides,
  };
}

describe('rankBySemanticSimilarity', () => {
  it('ranks by model-judged relevance to the query, highest first', async () => {
    const closeMatch = makeProduct({ id: 1, title: 'Close match' });
    const farMatch = makeProduct({ id: 2, title: 'Far match' });
    const scoreRelevance = vi.fn().mockResolvedValue(
      new Map([
        [1, 0.9],
        [2, 0],
      ]),
    );

    const matches = await rankBySemanticSimilarity('anything', {
      catalog: [farMatch, closeMatch],
      scoreRelevance,
    });

    expect(scoreRelevance).toHaveBeenCalledWith('anything', [
      farMatch,
      closeMatch,
    ]);
    expect(matches.map((match) => match.product.id)).toEqual([1]);
    expect(matches[0]?.score).toBeCloseTo(0.9);
  });

  it('filters out matches below the minimum relevance floor', async () => {
    const unrelated = makeProduct({ id: 1, title: 'Unrelated product' });
    const scoreRelevance = vi.fn().mockResolvedValue(new Map([[1, 0.2]]));

    const matches = await rankBySemanticSimilarity('anything', {
      catalog: [unrelated],
      scoreRelevance,
    });

    expect(matches).toHaveLength(0);
  });

  it('treats a product missing from the model response as zero relevance', async () => {
    const product = makeProduct({ id: 1 });
    // The model is instructed to omit products it judges irrelevant rather
    // than scoring every one of ~194 candidates explicitly -- an omission
    // must be treated the same as an explicit low score, not as a match.
    const scoreRelevance = vi.fn().mockResolvedValue(new Map());

    const matches = await rankBySemanticSimilarity('anything', {
      catalog: [product],
      scoreRelevance,
    });

    expect(matches).toEqual([]);
  });

  it('returns nothing at all when every match is weak, so the panel stays empty', async () => {
    const scoreRelevance = vi.fn().mockResolvedValue(
      new Map([
        [1, 0.3],
        [2, 0.25],
        [3, 0.34],
      ]),
    );

    const matches = await rankBySemanticSimilarity('hat', {
      catalog: [
        makeProduct({ id: 1 }),
        makeProduct({ id: 2 }),
        makeProduct({ id: 3 }),
      ],
      scoreRelevance,
    });

    expect(matches).toEqual([]);
  });

  it('caps results at topN', async () => {
    const catalog = Array.from({ length: 15 }, (_, index) =>
      makeProduct({ id: index + 1 }),
    );
    const scoreRelevance = vi
      .fn()
      .mockResolvedValue(new Map(catalog.map((product) => [product.id, 1])));

    const matches = await rankBySemanticSimilarity(
      'anything',
      { catalog, scoreRelevance },
      5,
    );

    expect(matches).toHaveLength(5);
  });

  it('returns an empty array without calling scoreRelevance when the catalog cache is empty', async () => {
    const scoreRelevance = vi.fn();

    const matches = await rankBySemanticSimilarity('anything', {
      catalog: [],
      scoreRelevance,
    });

    expect(matches).toEqual([]);
    expect(scoreRelevance).not.toHaveBeenCalled();
  });
});
