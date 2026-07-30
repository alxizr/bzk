export {
  DEFAULT_DUMMYJSON_LIMIT,
  DEFAULT_DUMMYJSON_SELECT_FIELDS,
  DEFAULT_DUMMYJSON_SKIP,
  resolveProductRetrievalPlan,
} from './retrieval.policy.js';
export {
  buildProductEmbeddingText,
  rankBySemanticSimilarity,
} from './semantic-search.js';
export type {
  CatalogEmbeddingEntry,
  SemanticMatch,
  SemanticSearchDependencies,
} from './semantic-search.js';
export type {
  DummyJsonCollectionQuery,
  DummyJsonEmptyQuery,
  DummyJsonEndpointPath,
  DummyJsonProductSelectField,
  DummyJsonRequestOperation,
  DummyJsonSearchQuery,
  ProductCatalogClient,
  ProductRetrievalCatalogRequest,
  ProductRetrievalCategoryRequest,
  ProductRetrievalClarifyPlan,
  ProductRetrievalContext,
  ProductRetrievalOffCatalogPlan,
  ProductRetrievalOptions,
  ProductRetrievalPlan,
  ProductRetrievalPolicyState,
  ProductRetrievalPriceBounds,
  ProductRetrievalRequest,
  ProductRetrievalRequestPlan,
  ProductRetrievalSearchRequest,
  ProductRetrievalSingleItemRequest,
  ProductRetrievalSortPlan,
} from './retrieval.types.js';
