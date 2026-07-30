import type {
  Conversation,
  ConversationPreview,
} from '../conversations/index.js';
import type { Message } from '../messages/index.js';
import type {
  ProductCard,
  ProductCategory,
  ProductCollection,
} from '../products/index.js';

export type RuntimeEnvironment = 'development' | 'test' | 'production';

export type HealthStatus = 'ok';

export type ReadinessStatus = 'ready' | 'degraded';

export type ReadinessConfigurationState = 'ok';

export type DependencyConfigurationState = 'configured' | 'not-configured';

// database is actually probed at request time (E6-T8); 'down' means
// configured but unreachable right now, distinct from never having been set up.
export type DependencyProbeState = 'configured' | 'not-configured' | 'down';

export interface HealthResponse {
  status: HealthStatus;
  service: string;
  version: string;
  environment: RuntimeEnvironment;
  timestamp: string;
  uptimeMs: number;
}

export interface ReadinessResponse {
  status: ReadinessStatus;
  service: string;
  version: string;
  timestamp: string;
  configuration: ReadinessConfigurationState;
  database: DependencyProbeState;
  // openai is reported as configured-only (key present or not) -- never
  // probed live, so as not to spend a real token on a health check.
  openai: DependencyConfigurationState;
}

export interface ConversationListResponse {
  conversations: ConversationPreview[];
}

export interface ConversationDetailResponse {
  conversation: Conversation;
  messages: Message[];
}

export interface ChatResponse {
  conversation: Conversation;
  assistantMessage: Message;
  products: ProductCard[];
}

export interface ProductSearchResponse extends ProductCollection {
  query: string;
}

export interface ProductCategoriesResponse {
  categories: ProductCategory[];
}

export interface ApiErrorResponse {
  status: 'error';
  message: string;
  code?: string;
}
