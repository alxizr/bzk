import type { AppConfig } from './app-config.types.js';
import { appConfigSchema } from './app-config.schema.js';

export function createAppConfig(
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const parsed = appConfigSchema.parse(env);

  return {
    nodeEnv: parsed.NODE_ENV,
    appName: parsed.APP_NAME,
    appVersion: parsed.APP_VERSION,
    apiPort: parsed.API_PORT,
    corsOrigin: parsed.CORS_ORIGIN,
    swaggerPath: parsed.SWAGGER_PATH,
    dummyjsonBaseUrl: parsed.DUMMYJSON_BASE_URL,
    openAiApiKey: parsed.OPENAI_API_KEY ?? null,
    openAiModel: parsed.OPENAI_MODEL,
    databaseUrl: parsed.DATABASE_URL ?? null,
    logLevel: parsed.LOG_LEVEL,
  };
}
