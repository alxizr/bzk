import type { RuntimeEnvironment } from '@bzk/contracts';

export type OpenAIModel = 'gpt-5.4-mini' | 'gpt-5.4-nano';

export type LogLevel =
  'fatal' | 'error' | 'warn' | 'info' | 'debug' | 'trace' | 'silent';

export interface AppConfig {
  nodeEnv: RuntimeEnvironment;
  appName: string;
  appVersion: string;
  apiPort: number;
  corsOrigin: string;
  swaggerPath: string;
  dummyjsonBaseUrl: string;
  openAiApiKey: string | null;
  openAiModel: OpenAIModel;
  databaseUrl: string | null;
  logLevel: LogLevel;
}
