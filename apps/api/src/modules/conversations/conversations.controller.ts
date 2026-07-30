import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import type {
  Conversation,
  ConversationDetailResponse,
  ConversationListResponse,
} from '@bzk/contracts';

import { ConversationsService } from './conversations.service.js';

const ANONYMOUS_SESSION_ID = 'anonymous';

@Controller('conversations')
@ApiTags('conversations')
export class ConversationsController {
  constructor(
    @Inject(ConversationsService)
    private readonly conversationsService: ConversationsService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Create a new conversation shell' })
  async create(
    @Headers('x-session-id') sessionId?: string,
  ): Promise<Conversation> {
    return this.conversationsService.createConversation(
      resolveSessionId(sessionId),
    );
  }

  @Get()
  @ApiOperation({ summary: 'List conversations for the active session' })
  async list(
    @Headers('x-session-id') sessionId?: string,
    // E5-T3 (finding C6): archived conversations are hidden from the
    // default list; this is the explicit opt-in to see them too. Archiving
    // never makes a conversation unreachable by id -- `get` below is
    // unaffected by this filter.
    @Query('includeArchived') includeArchived?: string,
  ): Promise<ConversationListResponse> {
    return {
      conversations: await this.conversationsService.listConversations(
        resolveSessionId(sessionId),
        includeArchived === 'true',
      ),
    };
  }

  @Get(':conversationId')
  @ApiOperation({ summary: 'Get a conversation transcript' })
  async get(
    @Param('conversationId') conversationId: string,
    @Headers('x-session-id') sessionId?: string,
  ): Promise<ConversationDetailResponse> {
    return this.conversationsService.getConversation(
      conversationId,
      resolveSessionId(sessionId),
    );
  }

  @Post(':conversationId/rename')
  @ApiOperation({ summary: 'Rename a conversation' })
  async rename(
    @Param('conversationId') conversationId: string,
    @Body('title') title: string,
    @Headers('x-session-id') sessionId?: string,
  ): Promise<Conversation> {
    return this.conversationsService.renameConversation(
      conversationId,
      resolveSessionId(sessionId),
      title,
    );
  }

  @Post(':conversationId/archive')
  @ApiOperation({ summary: 'Archive a conversation' })
  async archive(
    @Param('conversationId') conversationId: string,
    @Headers('x-session-id') sessionId?: string,
  ): Promise<Conversation> {
    return this.conversationsService.archiveConversation(
      conversationId,
      resolveSessionId(sessionId),
    );
  }

  @Post(':conversationId/unarchive')
  @ApiOperation({ summary: 'Restore an archived conversation to active' })
  async unarchive(
    @Param('conversationId') conversationId: string,
    @Headers('x-session-id') sessionId?: string,
  ): Promise<Conversation> {
    return this.conversationsService.unarchiveConversation(
      conversationId,
      resolveSessionId(sessionId),
    );
  }

  @Delete(':conversationId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a conversation' })
  async remove(
    @Param('conversationId') conversationId: string,
    @Headers('x-session-id') sessionId?: string,
  ): Promise<void> {
    await this.conversationsService.deleteConversation(
      conversationId,
      resolveSessionId(sessionId),
    );
  }
}

function resolveSessionId(sessionId?: string): string {
  const normalizedSessionId = sessionId?.trim();

  if (normalizedSessionId && normalizedSessionId.length > 0) {
    return normalizedSessionId;
  }

  return ANONYMOUS_SESSION_ID;
}
