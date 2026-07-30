import { defineConfig } from 'prisma/config';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    // Prisma resolves this config (including the datasource) before running any
    // command, including `generate`, which needs no live database at all. A
    // real DATABASE_URL is still required at runtime -- createDbClient throws
    // 'DATABASE_URL is required to create the Prisma client.' before any
    // connection is attempted (packages/db/src/db.client.ts). This placeholder
    // exists only so a cold clone with no env file can run `prisma generate`.
    url:
      process.env.DATABASE_URL ?? 'postgresql://placeholder:5432/placeholder',
  },
});
