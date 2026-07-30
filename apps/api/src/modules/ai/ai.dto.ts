import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

const chatMessagePartSchema = z.object({
  type: z.literal('text'),
  text: z.string().min(1),
});

const chatMessageSchema = z.object({
  id: z.string().min(1),
  role: z.enum(['user', 'assistant']),
  parts: z.array(chatMessagePartSchema).min(1),
});

export const aiChatRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1),
  conversationId: z.string().min(1).optional(),
  sessionId: z.string().min(1).optional(),
  // E4-T7 (finding C5): `context` used to be accepted here and interpolated
  // straight into the model's system prompt server-side -- a client-facing
  // prompt-injection channel. It is intentionally not a field on this schema
  // any more; z.object() strips unknown keys by default, so a client that
  // still sends one is silently ignored, not rejected. Retrieval context is
  // now derived server-side from the persisted transcript -- see
  // ConversationsService.deriveRetrievalContext.
  //
  // E6-T2 (finding C5): `options` (limit/skip/select passthrough to the
  // DummyJSON query) used to be accepted here too and forwarded unvalidated
  // -- DummyJSON treats `limit: 0` as "return the entire catalog," and
  // `options.limit ?? DEFAULT_DUMMYJSON_LIMIT` does not catch that (`??`
  // only falls back on null/undefined, not 0). No legitimate client sets
  // this today (apps/web never has), so it is removed the same way
  // `context` was: not a field on this schema at all, silently stripped by
  // z.object() rather than rejected. Retrieval always uses the fixed
  // server-side defaults (DEFAULT_DUMMYJSON_LIMIT/SKIP/SELECT_FIELDS).
});

export class AiChatRequestDto extends createZodDto(aiChatRequestSchema) {}
