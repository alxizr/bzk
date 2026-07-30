import { describe, expect, it } from 'vitest';

import { parseProductIntent } from '../intents/index.js';
import { buildProductCopilotSystemPrompt } from '../orchestration/index.js';
import { resolveProductRetrievalPlan } from '../retrieval/index.js';
import { epic54EvalCorpus } from './index.js';

describe('Epic 5.4 eval harness', () => {
  it.each(epic54EvalCorpus.promptSnapshots)(
    '$id',
    ({ context, expectedPrompt }) => {
      expect(buildProductCopilotSystemPrompt(context)).toBe(expectedPrompt);
    },
  );

  it.each(epic54EvalCorpus.intentPaths)(
    '$id',
    ({ rawIntent, expectedIntent, context, expectedPlan }) => {
      const parsedIntent = parseProductIntent(rawIntent);

      expect(parsedIntent).toEqual(expectedIntent);
      expect(resolveProductRetrievalPlan(parsedIntent, context)).toEqual(
        expectedPlan,
      );
    },
  );
});
