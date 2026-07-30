import { describe, expect, it } from 'vitest';

import {
  categoryIntentSchema,
  clarifyIntentSchema,
  offCatalogIntentSchema,
  parseProductIntent,
  parseProductToolIntent,
  productIntentSchema,
  productToolIntentSchema,
  searchIntentSchema,
  singleItemIntentSchema,
  sortIntentSchema,
} from './index.js';

describe('product intent schemas', () => {
  it.each([
    [searchIntentSchema, { kind: 'search', query: 'wireless headphones' }],
    [categoryIntentSchema, { kind: 'category', category: 'smartphones' }],
    [
      sortIntentSchema,
      { kind: 'sort', target: 'search', sortBy: 'price', order: 'asc' },
    ],
    [
      singleItemIntentSchema,
      { kind: 'single-item', productQuery: 'iphone 15' },
    ],
    [
      clarifyIntentSchema,
      {
        kind: 'clarify',
        question: 'What matters most?',
        missingInformation: ['budget'],
      },
    ],
    [
      offCatalogIntentSchema,
      {
        kind: 'off-catalog',
        requestedThing: 'flight to Tokyo',
        reason: 'travel is outside the catalog',
      },
    ],
  ])('accepts valid %o payloads', (schema, input) => {
    expect(schema.safeParse(input).success).toBe(true);
  });

  it('parses the discriminated union', () => {
    expect(
      parseProductIntent({
        kind: 'sort',
        target: 'category',
        sortBy: 'rating',
        order: 'desc',
      }),
    ).toEqual({
      kind: 'sort',
      target: 'category',
      sortBy: 'rating',
      order: 'desc',
    });
  });

  it('rejects single-item intents without an identifier', () => {
    expect(
      singleItemIntentSchema.safeParse({ kind: 'single-item' }).success,
    ).toBe(false);
    expect(productIntentSchema.safeParse({ kind: 'single-item' }).success).toBe(
      false,
    );
  });

  it('accepts a bare total intent on the tool schema only', () => {
    expect(parseProductToolIntent({ kind: 'total' })).toEqual({
      kind: 'total',
    });
    // 'total' resolves to no retrieval plan, so it must stay out of the
    // retrieval intent union that the strategy registry is keyed on.
    expect(productIntentSchema.safeParse({ kind: 'total' }).success).toBe(
      false,
    );
  });

  // The model must not be able to supply its own items or a precomputed sum --
  // that is exactly the reasoning the total intent exists to take away from it.
  it('rejects a total intent carrying any extra fields', () => {
    expect(
      productToolIntentSchema.safeParse({
        kind: 'total',
        items: [{ title: 'Made-up Product', price: 999 }],
      }).success,
    ).toBe(false);
    expect(
      productToolIntentSchema.safeParse({ kind: 'total', total: 42 }).success,
    ).toBe(false);
  });
});
