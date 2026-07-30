import { describe, expect, it } from 'vitest';

import {
  ConversationTurnLimitExceededError,
  ConversationTurnLimiter,
} from './conversation-turn-limiter.js';

function fakeClock(startMs = 0) {
  let current = startMs;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('ConversationTurnLimiter (E6-T11, finding H13)', () => {
  it('allows up to the configured ceiling, then throws on the next turn', () => {
    const clock = fakeClock();
    const limiter = new ConversationTurnLimiter(3, clock.now);

    limiter.recordTurn('conversation-a');
    limiter.recordTurn('conversation-a');
    limiter.recordTurn('conversation-a');

    expect(() => limiter.recordTurn('conversation-a')).toThrow(
      ConversationTurnLimitExceededError,
    );
  });

  it('tracks each conversation independently', () => {
    const clock = fakeClock();
    const limiter = new ConversationTurnLimiter(1, clock.now);

    limiter.recordTurn('conversation-a');
    expect(() => limiter.recordTurn('conversation-a')).toThrow(
      ConversationTurnLimitExceededError,
    );

    // A different conversation has its own, untouched budget.
    expect(() => limiter.recordTurn('conversation-b')).not.toThrow();
  });

  it('replenishes the budget once turns age out of the one-hour window', () => {
    const clock = fakeClock();
    const limiter = new ConversationTurnLimiter(2, clock.now);

    limiter.recordTurn('conversation-a');
    clock.advance(30 * 60 * 1000); // +30 minutes
    limiter.recordTurn('conversation-a');

    expect(() => limiter.recordTurn('conversation-a')).toThrow(
      ConversationTurnLimitExceededError,
    );

    clock.advance(31 * 60 * 1000); // the first turn is now over an hour old
    expect(() => limiter.recordTurn('conversation-a')).not.toThrow();
  });

  it('reports the conversation id and ceiling on the thrown error', () => {
    const clock = fakeClock();
    const limiter = new ConversationTurnLimiter(1, clock.now);

    limiter.recordTurn('conversation-a');

    try {
      limiter.recordTurn('conversation-a');
      expect.unreachable('expected recordTurn to throw');
    } catch (error) {
      expect(error).toBeInstanceOf(ConversationTurnLimitExceededError);
      const limitError = error as ConversationTurnLimitExceededError;
      expect(limitError.conversationId).toBe('conversation-a');
      expect(limitError.maxTurnsPerHour).toBe(1);
    }
  });
});
