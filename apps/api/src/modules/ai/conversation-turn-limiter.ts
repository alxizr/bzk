const DEFAULT_MAX_TURNS_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;

/**
 * E6-T11 (finding H13): a per-conversation ceiling so a stuck retry loop
 * (client-side or a runaway UI bug) cannot repeatedly re-spend this
 * assignment's metered OpenAI budget against one conversation. 30 turns/hour
 * is generous for interactive use -- a human rarely sends more than a
 * handful of messages a minute -- but bounds a runaway loop to a fixed,
 * small worst case. Framework-agnostic on purpose: this has no NestJS
 * dependency so it can be unit-tested without any HTTP/DI scaffolding; the
 * caller (AiService) is responsible for turning `ConversationTurnLimitExceededError`
 * into an HTTP-shaped refusal.
 *
 * In-memory only, per process, like `AiService`'s existing `categorySlugCache`
 * -- acceptable at this app's single-instance demo scope, not meant to
 * survive a restart or span multiple replicas.
 */
export class ConversationTurnLimiter {
  private readonly timestampsByConversation = new Map<string, number[]>();

  constructor(
    private readonly maxTurnsPerHour: number = DEFAULT_MAX_TURNS_PER_HOUR,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Throws `ConversationTurnLimitExceededError` and records nothing when the
   * conversation is already at its hourly ceiling; otherwise records this
   * turn's timestamp. Turns older than an hour are pruned on every call, so
   * the budget replenishes continuously rather than resetting on a fixed
   * clock boundary.
   */
  recordTurn(conversationId: string): void {
    const cutoff = this.now() - HOUR_MS;
    const recentTimestamps = (
      this.timestampsByConversation.get(conversationId) ?? []
    ).filter((timestamp) => timestamp > cutoff);

    if (recentTimestamps.length >= this.maxTurnsPerHour) {
      throw new ConversationTurnLimitExceededError(
        conversationId,
        this.maxTurnsPerHour,
      );
    }

    recentTimestamps.push(this.now());
    this.timestampsByConversation.set(conversationId, recentTimestamps);
  }
}

export class ConversationTurnLimitExceededError extends Error {
  constructor(
    readonly conversationId: string,
    readonly maxTurnsPerHour: number,
  ) {
    super(
      `Conversation ${conversationId} has reached its limit of ${maxTurnsPerHour} messages per hour. Please try again later or start a new conversation.`,
    );
    this.name = 'ConversationTurnLimitExceededError';
  }
}
