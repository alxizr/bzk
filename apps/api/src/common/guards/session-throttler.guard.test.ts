import { describe, expect, it } from 'vitest';

import { SessionThrottlerGuard } from './session-throttler.guard.js';

// Access the protected getTracker method directly for a fast, isolated unit
// test -- a live 25-rapid-request run against the running API (E6-T4) is what
// actually proves the throttling behavior end to end; this just locks down the
// tracker key logic in isolation.
type TrackerAccess = {
  getTracker(req: Record<string, unknown>): Promise<string>;
};

function getTracker(req: Record<string, unknown>): Promise<string> {
  const guard = Object.create(SessionThrottlerGuard.prototype) as TrackerAccess;
  return guard.getTracker(req);
}

describe('SessionThrottlerGuard (E6-T4, finding H13)', () => {
  it('tracks by the x-session-id header, not by IP', async () => {
    const tracker = await getTracker({
      headers: { 'x-session-id': 'session-abc' },
      ip: '203.0.113.5',
    });

    expect(tracker).toBe('session-abc');
  });

  it('falls back to a shared anonymous bucket when the header is missing', async () => {
    const tracker = await getTracker({ headers: {}, ip: '203.0.113.5' });

    expect(tracker).toBe('anonymous');
  });

  it('falls back to anonymous for a blank header value', async () => {
    const tracker = await getTracker({
      headers: { 'x-session-id': '   ' },
      ip: '203.0.113.5',
    });

    expect(tracker).toBe('anonymous');
  });
});
