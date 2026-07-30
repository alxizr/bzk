import { describe, expect, it } from 'vitest';

import { buildProductCopilotSystemPrompt } from '../orchestration/index.js';
import { liveFindings } from './index.js';

describe('live-testing findings (permanent regression guard)', () => {
  it.each(liveFindings)(
    '$id stays fixed ($foundVia)',
    ({ requiredPromptSnippets, problem }) => {
      const prompt = buildProductCopilotSystemPrompt();

      for (const snippet of requiredPromptSnippets) {
        expect(
          prompt,
          `Expected the system prompt to still contain "${snippet}" -- without it, this regresses: ${problem}`,
        ).toContain(snippet);
      }
    },
  );

  it('every finding has at least one required prompt snippet', () => {
    for (const finding of liveFindings) {
      expect(finding.requiredPromptSnippets.length).toBeGreaterThan(0);
    }
  });

  it('every finding id is unique', () => {
    const ids = liveFindings.map((finding) => finding.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
