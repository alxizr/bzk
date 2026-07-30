import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../common/index.js';
import { createDbClient, PrismaClient } from '../../infrastructure/db/index.js';

import { HealthController } from './health.controller.js';

// This provider is a dedicated instance scoped to health checks --
// deliberately not shared with ConversationsModule's own PrismaClient
// wiring, so a health probe can never contend with, or be blocked by, the
// connection actually serving requests. Returns null when its URL is
// unconfigured, matching the existing "not-configured" (never crash the API)
// behaviour rather than throwing at module-init time.
@Module({
  controllers: [HealthController],
  providers: [
    {
      provide: PrismaClient,
      useFactory: (config: AppConfig): PrismaClient | null => {
        if (!config.databaseUrl) {
          return null;
        }

        try {
          return createDbClient({ databaseUrl: config.databaseUrl });
        } catch {
          return null;
        }
      },
      inject: [APP_CONFIG],
    },
  ],
})
export class HealthModule {}
