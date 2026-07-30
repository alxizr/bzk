import type { ProductIntent } from '../intents/index.js';

import type {
  ProductRetrievalContext,
  ProductRetrievalOptions,
  ProductRetrievalPlan,
} from './retrieval.types.js';
import { resolveProductRetrievalPlanViaStrategy } from './retrieval.strategies.js';

export {
  DEFAULT_DUMMYJSON_LIMIT,
  DEFAULT_DUMMYJSON_SELECT_FIELDS,
  DEFAULT_DUMMYJSON_SKIP,
} from './retrieval.strategies.js';

// E12-T4 (design-patterns.md §6): this used to be a ~100-line switch over
// intent.kind with a nested second switch inside a local
// resolveSortRetrievalPlan. Both are now a Strategy + Factory registry in
// retrieval.strategies.ts -- this function is just the public entry point,
// unchanged in signature and behaviour (see retrieval.policy.test.ts,
// unedited by this refactor).
export function resolveProductRetrievalPlan(
  intent: ProductIntent,
  context: ProductRetrievalContext = {},
  options: ProductRetrievalOptions = {},
): ProductRetrievalPlan {
  return resolveProductRetrievalPlanViaStrategy(intent, context, options);
}
