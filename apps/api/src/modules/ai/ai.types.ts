import type { UIMessage } from 'ai';

import type { AiChatRequestDto } from './ai.dto.js';

export interface AiChatRequest {
  messages: UIMessage[];
  conversationId?: string | undefined;
  sessionId?: string | undefined;
}

// The validated request body (E6-T1, finding C5). Its `messages` shape is a
// runtime-checked subset of UIMessage (id, role in user|assistant, non-empty
// text parts) -- narrower than UIMessage's full type, but exactly what the
// web client actually sends (apps/web/src/lib/api.ts's toChatRequestMessages).
export type ValidatedAiChatRequest = AiChatRequestDto;
