import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * E6-T4 (finding H13): `/api/ai/chat` is unauthenticated and spends real
 * OpenAI budget per request. The default `ThrottlerGuard` tracks by
 * `req.ip` -- wrong for this app, where the client-generated `x-session-id`
 * header (see `ai.controller.ts`'s `resolveSessionId`) is the actual unit
 * of identity; keying by IP would throttle every session behind the same
 * NAT/proxy together, or let one session evade the limit by hopping
 * networks. Same anonymous-fallback convention as `resolveSessionId`, so a
 * missing header collapses to one shared 'anonymous' bucket rather than
 * bypassing the limit entirely.
 */
@Injectable()
export class SessionThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, unknown>): Promise<string> {
    const headers = req.headers as Record<string, unknown> | undefined;
    const sessionId = headers?.['x-session-id'];
    const normalized = typeof sessionId === 'string' ? sessionId.trim() : '';

    return normalized.length > 0 ? normalized : 'anonymous';
  }
}
