import { Module } from '@nestjs/common';

import { AiController } from './ai.controller.js';
import { AiService } from './ai.service.js';
import { ConversationsModule } from '../conversations/index.js';

@Module({
  imports: [ConversationsModule],
  controllers: [AiController],
  providers: [AiService],
})
export class AiModule {}
