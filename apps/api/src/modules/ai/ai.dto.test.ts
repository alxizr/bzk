import { describe, expect, it } from 'vitest';

import { aiChatRequestSchema } from './ai.dto.js';

describe('aiChatRequestSchema (E6-T2, finding C5)', () => {
  it('strips a client-supplied options field instead of forwarding it (limit: 0 must never reach the catalog)', () => {
    const parsed = aiChatRequestSchema.parse({
      messages: [
        { id: 'm1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
      ],
      options: { limit: 0, skip: 0, select: ['id'] },
    });

    expect(parsed).not.toHaveProperty('options');
  });

  it('still validates the messages shape normally alongside a stripped options field', () => {
    const parsed = aiChatRequestSchema.parse({
      messages: [
        {
          id: 'm1',
          role: 'user',
          parts: [{ type: 'text', text: 'show me watches' }],
        },
      ],
      options: { limit: 0 },
    });

    expect(parsed.messages).toHaveLength(1);
    expect(parsed.messages[0]).toMatchObject({ id: 'm1', role: 'user' });
  });
});
