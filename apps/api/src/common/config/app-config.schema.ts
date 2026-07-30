import { z } from 'zod';

export const appConfigSchema = z.object({
  NODE_ENV: z
    .enum(['development', 'test', 'production'])
    .default('development'),
  APP_NAME: z.string().min(1).default('BZK Shopping Copilot API'),
  APP_VERSION: z.string().min(1).default('0.1.0'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  CORS_ORIGIN: z.string().min(1).default('http://localhost:3000'),
  SWAGGER_PATH: z.string().min(1).default('docs'),
  DUMMYJSON_BASE_URL: z.string().url().default('https://dummyjson.com'),
  OPENAI_API_KEY: z.string().min(1).optional(),
  OPENAI_MODEL: z
    .enum(['gpt-5.4-mini', 'gpt-5.4-nano'])
    .default('gpt-5.4-mini'),
  DATABASE_URL: z.string().min(1).optional(),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
});
