import type { Product, ProductCollection } from '@bzk/contracts';

import type { ProductIntent } from '../intents/index.js';
import type { ProductSortField, ProductSortOrder } from '../intents/index.js';

export type DummyJsonProductSelectField =
  | 'id'
  | 'title'
  | 'description'
  | 'category'
  | 'price'
  | 'thumbnail'
  | 'brand'
  | 'rating'
  | 'discountPercentage'
  | 'stock'
  | 'availabilityStatus';

export type DummyJsonEndpointPath =
  | '/products'
  | '/products/search'
  | `/products/category/${string}`
  | `/products/${number}`;

export type DummyJsonRequestOperation =
  'getProducts' | 'searchProducts' | 'getProductsByCategory' | 'getProductById';

export type DummyJsonEmptyQuery = Record<string, never>;

export interface DummyJsonCollectionQuery {
  limit: number;
  skip: number;
  select: readonly DummyJsonProductSelectField[];
  sortBy?: ProductSortField;
  order?: ProductSortOrder;
}

export interface DummyJsonSearchQuery extends DummyJsonCollectionQuery {
  q: string;
}

export interface ProductRetrievalSortPlan {
  sortBy: ProductSortField;
  order: ProductSortOrder;
}

// DummyJSON has no price filter query parameter, so these bounds are applied
// client-side, after fetch (see product-copilot.ts's executeProductRetrievalRequest).
export interface ProductRetrievalPriceBounds {
  priceMin?: number | undefined;
  priceMax?: number | undefined;
}

export interface ProductRetrievalContext {
  lastSearchQuery?: string | undefined;
  lastCategorySlug?: string | undefined;
}

export interface ProductRetrievalOptions {
  limit?: number | undefined;
  skip?: number | undefined;
  select?: readonly DummyJsonProductSelectField[] | undefined;
}

export interface ProductRetrievalClarifyPlan {
  kind: 'clarify';
  question: string;
  missingInformation: string[];
}

export interface ProductRetrievalOffCatalogPlan {
  kind: 'off-catalog';
  requestedThing: string;
  reason: string;
  suggestion?: string | undefined;
}

export interface ProductRetrievalRequestBase {
  kind: 'request';
  operation: DummyJsonRequestOperation;
  endpoint: DummyJsonEndpointPath;
}

export interface ProductRetrievalCatalogRequest extends ProductRetrievalRequestBase {
  operation: 'getProducts';
  endpoint: '/products';
  query: DummyJsonCollectionQuery;
}

export interface ProductRetrievalSearchRequest extends ProductRetrievalRequestBase {
  operation: 'searchProducts';
  endpoint: '/products/search';
  query: DummyJsonSearchQuery;
  postSort?: ProductRetrievalSortPlan | undefined;
  priceBounds?: ProductRetrievalPriceBounds | undefined;
}

export interface ProductRetrievalCategoryRequest extends ProductRetrievalRequestBase {
  operation: 'getProductsByCategory';
  endpoint: `/products/category/${string}`;
  categorySlug: string;
  query: DummyJsonCollectionQuery;
  postSort?: ProductRetrievalSortPlan | undefined;
  priceBounds?: ProductRetrievalPriceBounds | undefined;
}

export interface ProductRetrievalSingleItemRequest extends ProductRetrievalRequestBase {
  operation: 'getProductById';
  endpoint: `/products/${number}`;
  productId: number;
  query: DummyJsonEmptyQuery;
}

export type ProductRetrievalRequest =
  | ProductRetrievalCatalogRequest
  | ProductRetrievalSearchRequest
  | ProductRetrievalCategoryRequest
  | ProductRetrievalSingleItemRequest;

export interface ProductRetrievalRequestPlan {
  kind: 'request';
  request: ProductRetrievalRequest;
}

export type ProductRetrievalPlan =
  | ProductRetrievalRequestPlan
  | ProductRetrievalClarifyPlan
  | ProductRetrievalOffCatalogPlan;

export interface ProductCatalogClient {
  getProducts(
    options?: DummyJsonCollectionQuery | undefined,
  ): Promise<ProductCollection>;
  searchProducts(
    query: string,
    options?: DummyJsonCollectionQuery | undefined,
  ): Promise<ProductCollection>;
  getProductsByCategory(
    slug: string,
    options?: DummyJsonCollectionQuery | undefined,
  ): Promise<ProductCollection>;
  getProductById(id: number): Promise<Product>;
}

export interface ProductRetrievalPolicyState {
  intent: ProductIntent;
  plan: ProductRetrievalPlan;
}
