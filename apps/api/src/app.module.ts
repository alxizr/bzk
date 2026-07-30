import { Module } from '@nestjs/common';
import { ThrottlerModule, minutes } from '@nestjs/throttler';

import { AppConfigModule } from './common/index.js';
import {
  AiModule,
  HealthModule,
  ObservabilityModule,
  ProductsModule,
} from './modules/index.js';

@Module({
  imports: [
    AppConfigModule,
    // E6-T4 (finding H13): registers the named throttler set(s) and the
    // default in-memory storage (fine for this single-process demo, not a
    // distributed deployment). This does NOT apply throttling anywhere by
    // itself -- no APP_GUARD is bound here, so every route stays
    // unthrottled by default. SessionThrottlerGuard is applied explicitly
    // only to the money-spending /ai/chat route (see AiController), not
    // globally, since conversation CRUD isn't a spend risk.
    ThrottlerModule.forRoot([{ name: 'default', ttl: minutes(1), limit: 20 }]),
    AiModule,
    HealthModule,
    ObservabilityModule,
    ProductsModule,
  ],
})
export class AppModule {}
