import type { PrismaClient } from '../prisma/generated/client.js';

export type DbClient = PrismaClient;

export interface DbClientConfig {
  databaseUrl: string | null;
}
