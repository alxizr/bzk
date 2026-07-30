import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../prisma/generated/client.js';

import type { DbClient, DbClientConfig } from './db.types.js';

export function createDbClient(config: DbClientConfig): DbClient {
  if (!config.databaseUrl) {
    throw new Error('DATABASE_URL is required to create the Prisma client.');
  }

  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: config.databaseUrl }),
  });
}
