import { describe, expect, it } from 'vitest';
import type { ProductCard, ProductWidgetGroup } from '@bzk/contracts';

import {
  buildTotalGuidance,
  computeConversationTotal,
} from './compute-total.js';

function card(overrides: Partial<ProductCard> & { id: number }): ProductCard {
  return {
    title: `Product ${overrides.id}`,
    description: 'A product.',
    category: 'misc',
    price: 10,
    thumbnail: 'thumb.png',
    brand: null,
    rating: null,
    ...overrides,
  };
}

function group(
  query: string | null,
  products: ProductCard[],
): ProductWidgetGroup {
  return { query, products };
}

describe('computeConversationTotal', () => {
  it('totals the top-ranked product from each distinct need', () => {
    const result = computeConversationTotal([
      group('shirt', [
        card({ id: 1, title: 'Cheap Shirt', price: 19.99 }),
        card({ id: 2, title: 'Other Shirt', price: 24.99 }),
      ]),
      group('shoes', [
        card({ id: 3, title: 'Running Shoes', price: 59.5 }),
        card({ id: 4, title: 'Other Shoes', price: 65 }),
      ]),
    ]);

    expect(result.lineItems).toEqual([
      { need: 'shirt', productId: 1, title: 'Cheap Shirt', price: 19.99 },
      { need: 'shoes', productId: 3, title: 'Running Shoes', price: 59.5 },
    ]);
    expect(result.total).toBe(79.49);
    expect(result.skippedNeeds).toEqual([]);
  });

  // The behavior the prompt could never be trusted to produce: several
  // candidates shown, none explicitly chosen, and it still resolves.
  it('picks the first option without asking when a need has many candidates', () => {
    const result = computeConversationTotal([
      group(
        'watch',
        Array.from({ length: 12 }, (_, index) =>
          card({ id: index + 1, price: (index + 1) * 10 }),
        ),
      ),
    ]);

    expect(result.lineItems).toHaveLength(1);
    expect(result.lineItems[0]).toMatchObject({ productId: 1, price: 10 });
    expect(result.total).toBe(10);
  });

  it('lets a later search for the same need supersede an earlier one', () => {
    const result = computeConversationTotal([
      group('shoes', [card({ id: 1, title: 'Pricey Shoes', price: 120 })]),
      group('shirt', [card({ id: 2, title: 'Shirt', price: 20 })]),
      // User re-searched shoes with a tighter budget; the newer set wins.
      group('shoes', [card({ id: 3, title: 'Budget Shoes', price: 45 })]),
    ]);

    expect(result.lineItems.map((item) => item.title)).toEqual([
      'Budget Shoes',
      'Shirt',
    ]);
    expect(result.total).toBe(65);
  });

  it('treats need labels as equal regardless of case and spacing', () => {
    const result = computeConversationTotal([
      group('  Running   Shoes ', [card({ id: 1, price: 50 })]),
      group('running shoes', [card({ id: 2, price: 30 })]),
    ]);

    expect(result.lineItems).toHaveLength(1);
    expect(result.total).toBe(30);
  });

  it('reports needs that returned no products instead of pricing them', () => {
    const result = computeConversationTotal([
      group('hat', []),
      group('belt', [card({ id: 1, price: 15.25 })]),
    ]);

    expect(result.skippedNeeds).toEqual(['hat']);
    expect(result.lineItems).toHaveLength(1);
    expect(result.total).toBe(15.25);
  });

  // Found live-testing: "sunglasses" then "under $25" became two needs whose
  // top result was the same product, and it was billed twice.
  it('counts one product once even when several needs resolve to it', () => {
    const sunglasses = card({
      id: 7,
      title: 'Classic Sun Glasses',
      price: 24.99,
    });
    const result = computeConversationTotal([
      group('sunglasses', [sunglasses]),
      group('under $25', [sunglasses]),
      group('shoes', [card({ id: 8, price: 79.99 })]),
    ]);

    expect(result.lineItems).toHaveLength(2);
    expect(result.lineItems[0]).toMatchObject({
      need: 'sunglasses',
      productId: 7,
    });
    expect(result.total).toBe(104.98);
  });

  it('rounds the sum once so float artifacts never reach the reply', () => {
    const result = computeConversationTotal([
      group('lemon', [card({ id: 1, price: 0.79 })]),
      group('water', [card({ id: 2, price: 0.99 })]),
      group('pepper', [card({ id: 3, price: 1.29 })]),
    ]);

    // 0.79 + 0.99 + 1.29 is 3.0700000000000003 in float arithmetic.
    expect(result.total).toBe(3.07);
  });

  it('returns an empty total for a conversation with no products yet', () => {
    const result = computeConversationTotal([]);

    expect(result).toEqual({ lineItems: [], total: 0, skippedNeeds: [] });
  });

  it('falls back to a positional label for an unlabelled group', () => {
    const result = computeConversationTotal([
      group(null, [card({ id: 1, price: 5 })]),
    ]);

    expect(result.lineItems[0]?.need).toBe('#0');
    expect(result.total).toBe(5);
  });
});

describe('buildTotalGuidance', () => {
  it('tells the model the figure is already correct and not to recalculate', () => {
    const guidance = buildTotalGuidance(
      computeConversationTotal([
        group('shirt', [card({ id: 1, title: 'Shirt', price: 20 })]),
      ]),
    );

    expect(guidance).toContain('do not recalculate it');
    expect(guidance).toContain('Total: $20.00');
    expect(guidance).toContain('shirt: Shirt at $20.00');
    expect(guidance).toContain('do not ask them which items to include');
  });

  it('names unpriced needs so they are not silently dropped', () => {
    const guidance = buildTotalGuidance(
      computeConversationTotal([
        group('hat', []),
        group('belt', [card({ id: 1, title: 'Belt', price: 15 })]),
      ]),
    );

    expect(guidance).toContain('still unresolved: hat');
  });

  it('tells the model to say so plainly when there is nothing to total', () => {
    const guidance = buildTotalGuidance(computeConversationTotal([]));

    expect(guidance).toContain('nothing to total');
    expect(guidance).toContain('do not invent a total');
  });
});
