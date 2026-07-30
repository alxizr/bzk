export type ProductIntentKind =
  'search' | 'category' | 'sort' | 'single-item' | 'clarify' | 'off-catalog';

export type ProductSortField = 'title' | 'price' | 'rating';
export type ProductSortOrder = 'asc' | 'desc';
export type ProductIntentTarget = 'catalog' | 'search' | 'category';

export interface SearchIntent {
  kind: 'search';
  query: string;
  priceMin?: number | undefined;
  priceMax?: number | undefined;
}

export interface CategoryIntent {
  kind: 'category';
  category: string;
  priceMin?: number | undefined;
  priceMax?: number | undefined;
}

export interface SortIntent {
  kind: 'sort';
  target: ProductIntentTarget;
  sortBy: ProductSortField;
  order: ProductSortOrder;
}

export interface SingleItemIntent {
  kind: 'single-item';
  productId?: number | undefined;
  productQuery?: string | undefined;
}

export interface ClarifyIntent {
  kind: 'clarify';
  question: string;
  missingInformation: string[];
}

export interface OffCatalogIntent {
  kind: 'off-catalog';
  requestedThing: string;
  reason: string;
  suggestion?: string | undefined;
}

export type ProductIntent =
  | SearchIntent
  | CategoryIntent
  | SortIntent
  | SingleItemIntent
  | ClarifyIntent
  | OffCatalogIntent;

/**
 * Ask for the running total of what has already been shown.
 *
 * Deliberately carries no fields. The model does not choose which items to
 * total, does not restate their prices, and does not do the arithmetic --
 * `computeConversationTotal` derives all of that from the product groups
 * already persisted for this conversation. Letting the model supply the items
 * is exactly the failure this intent exists to remove: it repeatedly asked
 * "which items should I total?" instead, for many turns, because with several
 * candidates shown per need it treated the choice as blocking. Code can make
 * that choice deterministically; the model cannot be relied on to.
 */
export interface TotalIntent {
  kind: 'total';
}

/**
 * What the tool actually accepts. `TotalIntent` is not a `ProductIntent`
 * because it resolves to no DummyJSON request at all -- keeping it out of that
 * union preserves the retrieval strategy registry's exhaustiveness guard,
 * which is meaningful only for kinds that map to a real retrieval plan.
 */
export type ProductToolIntent = ProductIntent | TotalIntent;
