import { describe, expect, it, vi } from 'vitest';

import type { ProductCard } from '@bzk/contracts';

import {
  buildProductEmbeddingText,
  rankBySemanticSimilarity,
  type CatalogEmbeddingEntry,
} from './semantic-search.js';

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

// Simple 2D vectors so cosine similarity is hand-verifiable: identical
// direction = 1, orthogonal = 0, opposite = -1. No real embedding model
// involved anywhere in this file.
function entry(
  product: ProductCard,
  embedding: number[],
): CatalogEmbeddingEntry {
  return { product, embedding };
}

describe('rankBySemanticSimilarity', () => {
  it('ranks by cosine similarity to the query, highest first', async () => {
    const closeMatch = makeProduct({ id: 1, title: 'Close match' });
    const farMatch = makeProduct({ id: 2, title: 'Far match' });
    const catalogEmbeddings = [
      entry(farMatch, [0, 1]), // orthogonal to the query -> similarity 0
      entry(closeMatch, [1, 0]), // identical direction -> similarity 1
    ];
    const embedQuery = vi.fn().mockResolvedValue([1, 0]);

    const matches = await rankBySemanticSimilarity('anything', {
      catalogEmbeddings,
      embedQuery,
    });

    expect(embedQuery).toHaveBeenCalledWith('anything');
    expect(matches.map((match) => match.product.id)).toEqual([1]);
    expect(matches[0]?.score).toBeCloseTo(1);
  });

  it('filters out matches below the minimum similarity floor (found live-testing "fast car" returning a wok)', async () => {
    const unrelated = makeProduct({ id: 1, title: 'Unrelated product' });
    const catalogEmbeddings = [entry(unrelated, [0, 1])];
    const embedQuery = vi.fn().mockResolvedValue([1, 0]);

    const matches = await rankBySemanticSimilarity('anything', {
      catalogEmbeddings,
      embedQuery,
    });

    expect(matches).toHaveLength(0);
  });

  // The reported bug: asked for "hats" (none in the catalog), ranking returned
  // an eyeshadow palette, a drinking glass and a motorcycle -- all scoring
  // 0.25-0.34, all clearing the old 0.25 floor. The model disowned them in
  // prose while the product panel rendered them as results. Anything in that
  // band must now be dropped; measured genuine matches all score 0.40+.
  it('drops weak-but-not-zero matches that used to clear the old floor', async () => {
    // [0.30, 0.954] against query [1, 0] is a cosine similarity of 0.30 --
    // above the old 0.25 floor, below the current one.
    const noise = makeProduct({ id: 1, title: 'Eyeshadow Palette' });
    const genuine = makeProduct({ id: 2, title: 'Sunglasses' });
    const catalogEmbeddings = [
      entry(noise, [0.3, 0.954]),
      entry(genuine, [0.45, 0.893]), // cosine 0.45
    ];
    const embedQuery = vi.fn().mockResolvedValue([1, 0]);

    const matches = await rankBySemanticSimilarity('hat', {
      catalogEmbeddings,
      embedQuery,
    });

    expect(matches.map((match) => match.product.title)).toEqual(['Sunglasses']);
  });

  it('returns nothing at all when every match is weak, so the panel stays empty', async () => {
    const catalogEmbeddings = [
      entry(makeProduct({ id: 1 }), [0.3, 0.954]), // 0.30
      entry(makeProduct({ id: 2 }), [0.25, 0.968]), // 0.25
      entry(makeProduct({ id: 3 }), [0.34, 0.94]), // 0.34
    ];
    const embedQuery = vi.fn().mockResolvedValue([1, 0]);

    const matches = await rankBySemanticSimilarity('hat', {
      catalogEmbeddings,
      embedQuery,
    });

    expect(matches).toEqual([]);
  });

  it('caps results at topN', async () => {
    const catalogEmbeddings = Array.from({ length: 15 }, (_, index) =>
      entry(makeProduct({ id: index + 1 }), [1, 0]),
    );
    const embedQuery = vi.fn().mockResolvedValue([1, 0]);

    const matches = await rankBySemanticSimilarity(
      'anything',
      { catalogEmbeddings, embedQuery },
      5,
    );

    expect(matches).toHaveLength(5);
  });

  it('returns an empty array without calling embedQuery when the catalog cache is empty', async () => {
    const embedQuery = vi.fn();

    const matches = await rankBySemanticSimilarity('anything', {
      catalogEmbeddings: [],
      embedQuery,
    });

    expect(matches).toEqual([]);
    expect(embedQuery).not.toHaveBeenCalled();
  });
});

describe('buildProductEmbeddingText', () => {
  it('combines title, description, and category, and never includes price', () => {
    const product = makeProduct({
      title: 'Red Hat',
      description: 'A cozy wool hat.',
      category: 'hats',
      price: 24.99,
    });

    const text = buildProductEmbeddingText(product);

    expect(text).toBe('Red Hat A cozy wool hat. hats');
    expect(text).not.toContain('24.99');
  });
});
