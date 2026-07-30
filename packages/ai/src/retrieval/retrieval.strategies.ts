// E12-T4 (design-patterns.md §6, Strategy + Factory): one pure strategy per
// intent kind, resolved by a registry keyed on `kind`. This replaces the
// switch that used to live in retrieval.policy.ts -- pure move, no behaviour
// change (see retrieval.policy.test.ts, unedited).
import type {
  ProductIntent,
  ProductIntentTarget,
  ProductSortField,
  ProductSortOrder,
} from '../intents/index.js';

import type {
  DummyJsonCollectionQuery,
  DummyJsonEmptyQuery,
  DummyJsonProductSelectField,
  DummyJsonSearchQuery,
  ProductRetrievalClarifyPlan,
  ProductRetrievalContext,
  ProductRetrievalOffCatalogPlan,
  ProductRetrievalOptions,
  ProductRetrievalPlan,
  ProductRetrievalPriceBounds,
  ProductRetrievalRequestPlan,
  ProductRetrievalSortPlan,
} from './retrieval.types.js';

export const DEFAULT_DUMMYJSON_LIMIT = 12;
export const DEFAULT_DUMMYJSON_SKIP = 0;
export const DEFAULT_DUMMYJSON_SELECT_FIELDS = [
  'id',
  'title',
  'description',
  'category',
  'price',
  'thumbnail',
  'brand',
  'rating',
] as const satisfies readonly DummyJsonProductSelectField[];

export interface RetrievalStrategy<I extends ProductIntent = ProductIntent> {
  readonly kind: I['kind'];
  plan(
    intent: I,
    context: ProductRetrievalContext,
    options: ProductRetrievalOptions,
  ): ProductRetrievalPlan;
}

// Keyed by every ProductIntent kind, one strategy each. Typed as a mapped
// type over the kind union (not `Record<string, ...>`) so the object
// literal below fails to compile if any kind is missing an entry -- this is
// the factory's exhaustiveness check. Adding a 7th intent kind to the union
// makes this type require a 7th key, and the literal below won't compile
// until one is added.
type RetrievalStrategyRegistry = {
  [K in ProductIntent['kind']]: RetrievalStrategy<
    Extract<ProductIntent, { kind: K }>
  >;
};

const searchStrategy: RetrievalStrategy<
  Extract<ProductIntent, { kind: 'search' }>
> = {
  kind: 'search',
  plan: (intent, _context, options) =>
    requestPlan({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'searchProducts',
        endpoint: '/products/search',
        query: createSearchQuery(intent.query, options),
        priceBounds: extractPriceBounds(intent),
      },
    }),
};

const categoryStrategy: RetrievalStrategy<
  Extract<ProductIntent, { kind: 'category' }>
> = {
  kind: 'category',
  plan: (intent, _context, options) =>
    requestPlan({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'getProductsByCategory',
        endpoint: `/products/category/${normalizeCategorySlug(intent.category)}`,
        categorySlug: normalizeCategorySlug(intent.category),
        query: createCollectionQuery(options),
        priceBounds: extractPriceBounds(intent),
      },
    }),
};

const sortStrategy: RetrievalStrategy<
  Extract<ProductIntent, { kind: 'sort' }>
> = {
  kind: 'sort',
  plan: (intent, context, options) =>
    resolveSortRetrievalPlan(
      intent.target,
      intent.sortBy,
      intent.order,
      context,
      options,
    ),
};

const singleItemStrategy: RetrievalStrategy<
  Extract<ProductIntent, { kind: 'single-item' }>
> = {
  kind: 'single-item',
  plan: (intent, _context, options) =>
    intent.productId !== undefined
      ? requestPlan({
          kind: 'request',
          request: {
            kind: 'request',
            operation: 'getProductById',
            endpoint: `/products/${intent.productId}`,
            productId: intent.productId,
            query: {} as DummyJsonEmptyQuery,
          },
        })
      : requestPlan({
          kind: 'request',
          request: {
            kind: 'request',
            operation: 'searchProducts',
            endpoint: '/products/search',
            query: createSearchQuery(intent.productQuery ?? '', {
              ...options,
              limit: 1,
            }),
          },
        }),
};

const clarifyStrategy: RetrievalStrategy<
  Extract<ProductIntent, { kind: 'clarify' }>
> = {
  kind: 'clarify',
  plan: (intent) =>
    ({
      kind: 'clarify',
      question: intent.question,
      missingInformation: intent.missingInformation,
    }) satisfies ProductRetrievalClarifyPlan,
};

const offCatalogStrategy: RetrievalStrategy<
  Extract<ProductIntent, { kind: 'off-catalog' }>
> = {
  kind: 'off-catalog',
  plan: (intent) =>
    ({
      kind: 'off-catalog',
      requestedThing: intent.requestedThing,
      reason: intent.reason,
      ...(intent.suggestion ? { suggestion: intent.suggestion } : {}),
    }) satisfies ProductRetrievalOffCatalogPlan,
};

const retrievalStrategyRegistry: RetrievalStrategyRegistry = {
  search: searchStrategy,
  category: categoryStrategy,
  sort: sortStrategy,
  'single-item': singleItemStrategy,
  clarify: clarifyStrategy,
  'off-catalog': offCatalogStrategy,
};

export function resolveProductRetrievalPlanViaStrategy(
  intent: ProductIntent,
  context: ProductRetrievalContext,
  options: ProductRetrievalOptions,
): ProductRetrievalPlan {
  const strategy = retrievalStrategyRegistry[intent.kind];
  // The registry's exhaustiveness (RetrievalStrategyRegistry, above) is
  // checked at the object-literal level: every kind must have an entry or
  // this file fails to compile. What TS *cannot* do is correlate "the
  // strategy selected by intent.kind" with "the still-general ProductIntent
  // type of `intent`" at this generic call site (a known limitation with
  // indexing a mapped type by a non-literal key) -- so `intent` widens to a
  // union `plan` doesn't accept without a cast. This does not weaken the
  // exhaustiveness guarantee above; it is the standard, expected shape of
  // this pattern in TypeScript.
  return strategy.plan(intent as never, context, options);
}

function resolveSortRetrievalPlan(
  target: ProductIntentTarget,
  sortBy: ProductSortField,
  order: ProductSortOrder,
  context: ProductRetrievalContext,
  options: ProductRetrievalOptions,
): ProductRetrievalPlan {
  return sortTargetStrategyRegistry[target](sortBy, order, context, options);
}

// The second switch §6 calls out: sort's own three targets (catalog/search/
// category), now a registry keyed on `target` for the same reason as the
// outer one.
type SortTargetStrategy = (
  sortBy: ProductSortField,
  order: ProductSortOrder,
  context: ProductRetrievalContext,
  options: ProductRetrievalOptions,
) => ProductRetrievalPlan;

const sortTargetStrategyRegistry: Record<
  ProductIntentTarget,
  SortTargetStrategy
> = {
  catalog: (sortBy, order, _context, options) =>
    requestPlan({
      kind: 'request',
      request: {
        kind: 'request',
        operation: 'getProducts',
        endpoint: '/products',
        query: createCatalogQuery(options, { sortBy, order }),
      },
    }),
  search: (sortBy, order, context, options) => {
    if (!context.lastSearchQuery) {
      return clarifyPlan('Which search results should I sort?', [
        'search query',
      ]);
    }

    return requestPlan(
      {
        kind: 'request',
        request: {
          kind: 'request',
          operation: 'searchProducts',
          endpoint: '/products/search',
          query: createSearchQuery(context.lastSearchQuery, options),
        },
      },
      { sortBy, order },
    );
  },
  category: (sortBy, order, context, options) => {
    if (!context.lastCategorySlug) {
      return clarifyPlan('Which category should I sort?', ['category']);
    }

    const categorySlug = normalizeCategorySlug(context.lastCategorySlug);

    return requestPlan(
      {
        kind: 'request',
        request: {
          kind: 'request',
          operation: 'getProductsByCategory',
          endpoint: `/products/category/${categorySlug}`,
          categorySlug,
          query: createCollectionQuery(options),
        },
      },
      { sortBy, order },
    );
  },
};

function requestPlan(
  plan: ProductRetrievalRequestPlan,
  postSort?: ProductRetrievalSortPlan,
): ProductRetrievalPlan {
  if (!postSort) {
    return plan;
  }

  const request = plan.request;

  if (
    request.operation === 'searchProducts' ||
    request.operation === 'getProductsByCategory'
  ) {
    return {
      kind: 'request',
      request: {
        ...request,
        postSort,
      },
    } satisfies ProductRetrievalPlan;
  }

  return plan;
}

function createCollectionQuery(
  options: ProductRetrievalOptions,
): DummyJsonCollectionQuery {
  return {
    limit: options.limit ?? DEFAULT_DUMMYJSON_LIMIT,
    skip: options.skip ?? DEFAULT_DUMMYJSON_SKIP,
    select: options.select ?? DEFAULT_DUMMYJSON_SELECT_FIELDS,
  };
}

function createCatalogQuery(
  options: ProductRetrievalOptions,
  sort: ProductRetrievalSortPlan,
): DummyJsonCollectionQuery {
  return {
    ...createCollectionQuery(options),
    sortBy: sort.sortBy,
    order: sort.order,
  };
}

function createSearchQuery(
  query: string,
  options: ProductRetrievalOptions,
): DummyJsonSearchQuery {
  return {
    q: normalizeSearchQuery(query),
    ...createCollectionQuery(options),
  };
}

function clarifyPlan(
  question: string,
  missingInformation: string[],
): ProductRetrievalPlan {
  return {
    kind: 'clarify',
    question,
    missingInformation,
  } satisfies ProductRetrievalClarifyPlan;
}

function normalizeSearchQuery(query: string): string {
  return query.trim().replace(/\s+/g, ' ');
}

function extractPriceBounds(intent: {
  priceMin?: number | undefined;
  priceMax?: number | undefined;
}): ProductRetrievalPriceBounds | undefined {
  if (intent.priceMin === undefined && intent.priceMax === undefined) {
    return undefined;
  }

  return {
    ...(intent.priceMin !== undefined ? { priceMin: intent.priceMin } : {}),
    ...(intent.priceMax !== undefined ? { priceMax: intent.priceMax } : {}),
  };
}

function normalizeCategorySlug(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
