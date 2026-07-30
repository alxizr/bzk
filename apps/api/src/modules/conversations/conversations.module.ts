import { Module } from '@nestjs/common';

import { APP_CONFIG, type AppConfig } from '../../common/index.js';
import { PrismaClient, createDbClient } from '../../infrastructure/db/index.js';
import {
  PrismaConversationRepository,
  PrismaMessageRepository,
  PrismaUnitOfWork,
} from '../../infrastructure/prisma/index.js';

import {
  CONVERSATION_REPOSITORY,
  MESSAGE_REPOSITORY,
  UNIT_OF_WORK,
} from './application/ports/index.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';

// E12-T2 (design-patterns.md SS3/SS4/SS5): binds each port's Symbol token to
// its Prisma adapter here -- the one place in the module allowed to know
// the concrete implementation. ConversationsService depends on the tokens,
// never on PrismaClient directly.
@Module({
  controllers: [ConversationsController],
  providers: [
    ConversationsService,
    {
      provide: PrismaClient,
      useFactory: (config: AppConfig) =>
        createDbClient({ databaseUrl: config.databaseUrl }),
      inject: [APP_CONFIG],
    },
    {
      provide: CONVERSATION_REPOSITORY,
      useFactory: (db: PrismaClient) => new PrismaConversationRepository(db),
      inject: [PrismaClient],
    },
    {
      provide: MESSAGE_REPOSITORY,
      useFactory: (db: PrismaClient) => new PrismaMessageRepository(db),
      inject: [PrismaClient],
    },
    {
      provide: UNIT_OF_WORK,
      useFactory: (db: PrismaClient) => new PrismaUnitOfWork(db),
      inject: [PrismaClient],
    },
  ],
  exports: [ConversationsService],
})
export class ConversationsModule {}
