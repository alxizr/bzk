export {
  buildTotalGuidance,
  computeConversationTotal,
} from './compute-total.js';
export type { ConversationTotal, TotalLineItem } from './compute-total.js';
export {
  buildProductCopilotSystemPrompt,
  createProductCopilotStream,
  executeProductIntent,
  PRODUCT_COPILOT_MAX_TOOL_CALLS,
  PRODUCT_COPILOT_STEP_LIMIT,
} from './product-copilot.js';
export type {
  ProductCopilotCatalogUnavailableExecution,
  ProductCopilotClarifyExecution,
  ProductCopilotExecutionInput,
  ProductCopilotExecutionResult,
  ProductCopilotOffCatalogExecution,
  ProductCopilotRequestExecution,
  ProductCopilotStreamDependencies,
  ProductCopilotStreamInput,
  ProductCopilotStreamInvoker,
  ProductCopilotStreamResult,
  ProductCopilotTotalExecution,
} from './product-copilot.types.js';
