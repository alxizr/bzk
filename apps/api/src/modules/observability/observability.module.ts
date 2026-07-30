import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';

import { Module, RequestMethod } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';

import { APP_CONFIG, type AppConfig } from '../../common/index.js';
import { AiController } from '../ai/ai.controller.js';
import { ConversationsController } from '../conversations/conversations.controller.js';
import { HealthController } from '../health/health.controller.js';

@Module({
  imports: [
    LoggerModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        pinoHttp: {
          level: config.logLevel,
          // E6-T5 (finding H13): pino-http's default genReqId just
          // increments an integer and never touches the response -- there
          // is no way for a client to correlate a server error with its own
          // log line. Generating the id here (not via a separate
          // middleware) guarantees it's set at the exact point pino-http
          // reads req.id for every request, success or failure, with no
          // dependency on middleware registration order.
          genReqId: (_request: unknown, response: ServerResponse) => {
            const requestId = randomUUID();
            response.setHeader('x-request-id', requestId);
            return requestId;
          },
        },
        forRoutes: [AiController, ConversationsController, HealthController],
        exclude: [
          { path: 'health', method: RequestMethod.GET },
          { path: 'ready', method: RequestMethod.GET },
        ],
      }),
    }),
  ],
})
export class ObservabilityModule {}
