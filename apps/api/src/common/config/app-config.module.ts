import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { createAppConfig } from './app-config.js';
import { APP_CONFIG } from './app-config.token.js';

@Global()
@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
  ],
  providers: [
    {
      provide: APP_CONFIG,
      useFactory: () => createAppConfig(process.env),
    },
  ],
  exports: [APP_CONFIG],
})
export class AppConfigModule {}
