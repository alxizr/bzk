import { randomUUID } from 'node:crypto';

import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Inject,
  Logger,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  createIdGenerator,
  pipeUIMessageStreamToResponse,
  toUIMessageStream,
} from 'ai';
import type { Response } from 'express';
import { ZodValidationPipe } from 'nestjs-zod';

import { SessionThrottlerGuard } from '../../common/guards/index.js';
import { ConversationsService } from '../conversations/index.js';
import { AiChatRequestDto } from './ai.dto.js';
import { AiService } from './ai.service.js';

@Controller('ai')
@ApiTags('ai')
export class AiController {
  private readonly logger = new Logger(AiController.name);

  constructor(
    @Inject(AiService) private readonly aiService: AiService,
    @Inject(ConversationsService)
    private readonly conversationsService: ConversationsService,
  ) {}

  @Post('chat')
  // E6-T4 (finding H13): applied per-route, not as a global APP_GUARD --
  // this is the one endpoint that spends real OpenAI budget per call.
  @UseGuards(SessionThrottlerGuard)
  @ApiOperation({ summary: 'Stream a product discovery response' })
  async chat(
    // E6-T1 (finding C5): the DTO is passed explicitly to the pipe rather than
    // relying on app.useGlobalPipes(new ZodValidationPipe())'s metatype
    // auto-detection alone. Verified live: with only the global registration,
    // ArgumentMetadata.metatype did not resolve to AiChatRequestDto for this
    // parameter (isZodDto(metatype) was false), so validation silently passed
    // through and a `{}` body reached convertToModelMessages, crashing with a
    // 500 ("messages is not iterable") instead of a 400. Explicit per-route
    // application is the reliable path; the global pipe stays registered as
    // defense-in-depth for any future route whose metatype does resolve.
    @Body(new ZodValidationPipe(AiChatRequestDto)) body: AiChatRequestDto,
    @Res() response: Response,
    @Headers('x-session-id') sessionId?: string,
  ): Promise<void> {
    const conversationId = body.conversationId ?? randomUUID();
    const resolvedSessionId = resolveSessionId(sessionId);

    if (body.sessionId && body.sessionId !== resolvedSessionId) {
      throw new BadRequestException('Session ID mismatch.');
    }

    response.setHeader('x-conversation-id', conversationId);
    response.setHeader('x-session-id', resolvedSessionId);

    // E4-T7 (finding C5): retrieval context is derived from the persisted
    // transcript, not read from the request body -- a client can no longer
    // inject arbitrary text into the system prompt via a "context" field. See
    // ConversationsService.deriveRetrievalContext's doc comment for exactly
    // what it derives and why. Returns undefined for a brand-new
    // conversation (nothing persisted yet), which is the correct "no prior
    // context" case, not an error.
    // Both derived from the same persisted transcript, for the same
    // no-client-injection reason. priorProductGroups is what a {"kind":"total"}
    // tool call sums over -- see compute-total.ts.
    const [context, priorProductGroups] = await Promise.all([
      this.conversationsService.deriveRetrievalContext(
        conversationId,
        resolvedSessionId,
      ),
      this.conversationsService.derivePriorProductGroups(
        conversationId,
        resolvedSessionId,
      ),
    ]);

    const result = await this.aiService.streamChat(
      body,
      context,
      conversationId,
      priorProductGroups,
    );
    // E2-T10 (finding C4): consumeStream() reads result's own internal view of
    // the generation, independent of the toUIMessageStream/pipe consumption
    // below. Per ai@7.0.37's own doc comment, it "removes the backpressure and
    // allows the stream to finish" -- i.e. if the HTTP client disconnects
    // mid-stream, piping to a dead response can stall, which would otherwise
    // leave the model generation (and this transcript) unfinished. This keeps
    // generation completing, and persistTranscript in onEnd below firing,
    // even when the client walks away. Confirmed empirically across several
    // live turns (E2-T1..T8): persisted content matched the streamed response
    // every time, so the two consumers do not race destructively. Intentional,
    // not a leftover.
    void result.consumeStream();

    pipeUIMessageStreamToResponse({
      response,
      stream: toUIMessageStream({
        stream: result.stream,
        originalMessages: body.messages,
        generateMessageId: createIdGenerator({ prefix: 'msg', size: 16 }),
        // E5-T10/E5-T11 (finding H14): onEnd's returned promise is awaited by
        // the underlying TransformStream's flush() (verified in
        // node_modules/ai/dist/index.js's handleUIMessageStreamFinish --
        // `async flush() { await callOnEnd(); }`), so persistence always
        // completes before the stream is allowed to close -- there is no
        // read race with a client GET issued after the stream ends.
        // BUT: letting persistTranscript's rejection propagate uncaught (as
        // this used to) makes flush() itself reject, which errors the
        // TransformStream and corrupts the SSE response -- live-verified by
        // killing Postgres mid-stream: the client still received the full,
        // correct assistant text, but the response was cut short (no
        // trailing `[DONE]`) while still reporting a clean HTTP 200 with no
        // read error. The client had no way to detect this -- it treated
        // the stream as a normal success and then trusted its post-stream
        // GET, silently wiping the transcript to whatever the server
        // actually persisted (nothing). Catching and logging here keeps the
        // stream itself well-formed; apps/web/src/lib/api.ts's sendChat now
        // verifies its post-stream GET actually reflects the turn before
        // trusting it, which is what actually surfaces this failure to the
        // user.
        onEnd: async ({ messages }) => {
          try {
            await this.conversationsService.persistTranscript({
              conversationId,
              sessionId: resolvedSessionId,
              messages,
            });
          } catch (error) {
            this.logger.error(
              `Failed to persist transcript for conversation ${conversationId}: ${
                error instanceof Error ? error.message : String(error)
              }`,
              error instanceof Error ? error.stack : undefined,
            );
          }
        },
      }),
    });
  }
}

function resolveSessionId(sessionId?: string): string {
  const normalizedSessionId = sessionId?.trim();

  if (normalizedSessionId && normalizedSessionId.length > 0) {
    return normalizedSessionId;
  }

  return 'anonymous';
}
