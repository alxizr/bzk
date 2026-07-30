import { describe, expect, it } from 'vitest';

import { resolveCorsOptions } from './cors.js';

describe('resolveCorsOptions (E6-T6, finding H13)', () => {
  it('reflects the configured origin with credentials enabled for a specific origin', () => {
    expect(resolveCorsOptions('http://localhost:3000')).toEqual({
      origin: 'http://localhost:3000',
      credentials: true,
    });
  });

  it('never pairs the wildcard origin with credentials', () => {
    expect(resolveCorsOptions('*')).toEqual({
      origin: true,
      credentials: false,
    });
  });
});
