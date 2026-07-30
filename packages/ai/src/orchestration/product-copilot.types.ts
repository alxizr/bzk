import type { streamText, UIMessage } from 'ai';

import type { ProductCard, ProductWidgetGroup } from '@bzk/contracts';

import type {
  ProductCatalogClient,
  ProductRetrievalContext,
  ProductRetrievalOptions,
  ProductRetrievalRequestPlan,
  SemanticSearchDependencies,
} from '../retrieval/index.js';
import type { ProductToolIntent } from '../intents/index.js';
import type { ConversationTotal, TotalLineItem } from './compute-total.js';

export type ProductCopilotStreamOptions = Parameters<typeof streamText>[0];

export interface ProductCopilotStreamInput {
  model: ProductCopilotStreamOptions['model'];
  messages: UIMessage[];
  catalog: ProductCatalogClient;
  context?: ProductRetrievalContext | undefined;
  options?: ProductRetrievalOptions | undefined;
  // E4-T3 (finding H11): the real DummyJSON category slugs, so the model can
  // only choose a category that actually exists instead of guessing (e.g.
  // "laptop" instead of the real slug "laptops"). Undefined/empty means the
  // caller could not fetch the list -- the prompt falls back to its prior,
  // unconstrained wording rather than failing the turn.
  categorySlugs?: string[] | undefined;
  // Present when the caller successfully built a catalog cache to rank
  // against. Absent means this turn falls back to DummyJSON's own literal
  // search (see executeProductRetrievalRequest) rather than failing the
  // whole turn.
  semanticSearch?: SemanticSearchDependencies | undefined;
  // Derived server-side from the persisted transcript; what a 'total' intent
  // is computed from. See ProductCopilotExecutionInput.priorProductGroups.
  priorProductGroups?: ProductWidgetGroup[] | undefined;
}

export type ProductCopilotStreamResult = Awaited<ReturnType<typeof streamText>>;

export type ProductCopilotStreamInvoker = typeof streamText;

export interface ProductCopilotStreamDependencies {
  streamText?: ProductCopilotStreamInvoker | undefined;
}

export interface ProductCopilotExecutionInput {
  intent: ProductToolIntent;
  catalog: ProductCatalogClient;
  context?: ProductRetrievalContext | undefined;
  options?: ProductRetrievalOptions | undefined;
  semanticSearch?: SemanticSearchDependencies | undefined;
  // Every product group already shown in this conversation, oldest first,
  // derived server-side from the persisted transcript (never client-supplied,
  // same reasoning as `context` -- see deriveRetrievalContext). This is what a
  // 'total' intent is computed from; absent or empty means there is nothing to
  // total yet, which is answered honestly rather than guessed at.
  priorProductGroups?: ProductWidgetGroup[] | undefined;
}

export interface ProductCopilotRequestExecution {
  kind: 'request';
  plan: ProductRetrievalRequestPlan;
  products: ProductCard[];
  total: number;
  assistantGuidance: string;
}

export interface ProductCopilotClarifyExecution {
  kind: 'clarify';
  question: string;
  missingInformation: string[];
  assistantGuidance: string;
}

/**
 * The result of a 'total' intent. `total` and `lineItems` are computed by
 * `computeConversationTotal`, not by the model -- the model's only job is to
 * read them out and repeat the stated assumption about which item was used for
 * each need.
 */
export interface ProductCopilotTotalExecution extends ConversationTotal {
  kind: 'total';
  lineItems: TotalLineItem[];
  assistantGuidance: string;
}

export interface ProductCopilotOffCatalogExecution {
  kind: 'off-catalog';
  requestedThing: string;
  reason: string;
  suggestion?: string | undefined;
  assistantGuidance: string;
}

// E4-T9: the catalog client (DummyJSON over HTTP) can reject -- network
// error, timeout, 5xx -- at any point during retrieval. Rather than letting
// that throw out of the tool's execute() and surface as a 500 to the user,
// executeProductIntent catches it and returns this instead, so the model can
// apologize in speech.
export interface ProductCopilotCatalogUnavailableExecution {
  kind: 'catalog-unavailable';
  assistantGuidance: string;
}

export type ProductCopilotExecutionResult =
  | ProductCopilotRequestExecution
  | ProductCopilotClarifyExecution
  | ProductCopilotOffCatalogExecution
  | ProductCopilotCatalogUnavailableExecution
  | ProductCopilotTotalExecution;
