import { HttpException, HttpStatus } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AppConfig } from '../../common/index.js';
import type { AiChatRequest } from './ai.types.js';

const getCategoryList = vi.fn(async () => [] as string[]);
const getProducts = vi.fn(async () => ({
  products: [
    {
      id: 1,
      title: 'Brown Leather Belt',
      description: 'A genuine leather belt.',
      category: 'mens-accessories',
      price: 25,
      thumbnail: 'belt.png',
      brand: 'A' as string | null,
      rating: 4.2 as number | null,
    },
  ],
  total: 1,
  skip: 0,
  limit: 0,
}));
const createDummyJsonClient = vi.fn(() => ({ getCategoryList, getProducts }));

vi.mock('../../infrastructure/dummyjson/index.js', () => ({
  createDummyJsonClient: (...args: unknown[]) =>
    createDummyJsonClient(...(args as [])),
}));

const modelFactory = vi.fn(() => ({ modelId: 'mock-model' }));
const createOpenAI = vi.fn(() => modelFactory);

vi.mock('@ai-sdk/openai', () => ({
  createOpenAI: (...args: unknown[]) => createOpenAI(...(args as [])),
}));

const generateObject = vi.fn(
  async (
    ..._args: unknown[]
  ): Promise<{ object: { matches: { id: number; score: number }[] } }> => ({
    object: { matches: [] },
  }),
);

vi.mock('ai', () => ({
  generateObject: (...args: unknown[]) => generateObject(...(args as [])),
}));

const createProductCopilotStream = vi.fn(async (..._args: unknown[]) => ({
  stream: {},
  consumeStream: vi.fn(),
}));

vi.mock('@bzk/ai', () => ({
  createProductCopilotStream: (...args: unknown[]) =>
    createProductCopilotStream(...(args as [])),
  DEFAULT_DUMMYJSON_SELECT_FIELDS: [
    'id',
    'title',
    'description',
    'category',
    'price',
    'thumbnail',
    'brand',
    'rating',
  ],
}));

const { AiService } = await import('./ai.service.js');

const baseConfig: AppConfig = {
  nodeEnv: 'test',
  appName: 'BZK Shopping Copilot API',
  appVersion: '0.1.4',
  apiPort: 3001,
  corsOrigin: 'http://localhost:3000',
  swaggerPath: 'docs',
  dummyjsonBaseUrl: 'https://dummyjson.test',
  openAiApiKey: 'test-key',
  openAiModel: 'gpt-5.4-mini',
  databaseUrl: null,
  logLevel: 'info',
};

const request: AiChatRequest = {
  messages: [
    { id: 'msg-1', role: 'user', parts: [{ type: 'text', text: 'hi' }] },
  ],
};

describe('AiService.streamChat turn ceiling (E6-T11, finding H13)', () => {
  beforeEach(() => {
    createOpenAI.mockClear();
    modelFactory.mockClear();
    createProductCopilotStream.mockClear();
    createDummyJsonClient.mockClear();
    getCategoryList.mockClear();
  });

  it('serves up to 30 turns for one conversation, then refuses the 31st with no OpenAI call', async () => {
    const service = new AiService(baseConfig);

    for (let turn = 1; turn <= 30; turn += 1) {
      await service.streamChat(request, undefined, 'conversation-a');
    }

    expect(createProductCopilotStream).toHaveBeenCalledTimes(30);
    // One createOpenAI construction per turn (the chat model, reused for both
    // streaming and semantic relevance scoring -- there is no separate
    // embedding client to construct).
    expect(createOpenAI).toHaveBeenCalledTimes(30);

    await expect(
      service.streamChat(request, undefined, 'conversation-a'),
    ).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
    });

    // The refusal must short-circuit before any OpenAI/model construction.
    expect(createOpenAI).toHaveBeenCalledTimes(30);
    expect(createProductCopilotStream).toHaveBeenCalledTimes(30);
  });

  it('throws an HttpException with a 429 status once the ceiling is hit', async () => {
    const service = new AiService(baseConfig);

    for (let turn = 1; turn <= 30; turn += 1) {
      await service.streamChat(request, undefined, 'conversation-b');
    }

    await expect(
      service.streamChat(request, undefined, 'conversation-b'),
    ).rejects.toBeInstanceOf(HttpException);
  });

  it('does not throttle a different conversation once one conversation is at its ceiling', async () => {
    const service = new AiService(baseConfig);

    for (let turn = 1; turn <= 30; turn += 1) {
      await service.streamChat(request, undefined, 'conversation-c');
    }

    await expect(
      service.streamChat(request, undefined, 'conversation-d'),
    ).resolves.toBeDefined();
  });
});

describe('AiService.streamChat retrieval method', () => {
  beforeEach(() => {
    createOpenAI.mockClear();
    modelFactory.mockClear();
    generateObject.mockClear();
    createProductCopilotStream.mockClear();
    createDummyJsonClient.mockClear();
    getCategoryList.mockClear();
    getProducts.mockClear();
  });

  it('builds a catalog cache and passes it through with a working relevance scorer', async () => {
    const service = new AiService(baseConfig);

    await service.streamChat(request, undefined, 'conv-semantic');

    expect(getProducts).toHaveBeenCalledWith(
      expect.objectContaining({ limit: 0 }),
    );
    expect(createProductCopilotStream).toHaveBeenCalledWith(
      expect.objectContaining({
        semanticSearch: expect.objectContaining({
          catalog: [
            expect.objectContaining({ title: 'Brown Leather Belt' }),
          ],
          scoreRelevance: expect.any(Function),
        }),
      }),
    );

    // The scorer is a thin wrapper around generateObject using the same chat
    // model already built for this turn -- no separate embedding client.
    generateObject.mockResolvedValueOnce({
      object: { matches: [{ id: 1, score: 0.9 }] },
    });
    const { semanticSearch } = createProductCopilotStream.mock
      .calls[0]?.[0] as {
      semanticSearch: {
        catalog: { id: number }[];
        scoreRelevance: (
          query: string,
          candidates: unknown[],
        ) => Promise<Map<number, number>>;
      };
    };
    const scores = await semanticSearch.scoreRelevance('belt', [
      semanticSearch.catalog[0],
    ]);

    expect(generateObject).toHaveBeenCalledWith(
      expect.objectContaining({
        model: { modelId: 'mock-model' },
        prompt: expect.stringContaining('belt'),
      }),
    );
    expect(scores.get(1)).toBe(0.9);
  });

  it('caches the catalog across turns instead of rebuilding them every time', async () => {
    const service = new AiService(baseConfig);

    await service.streamChat(request, undefined, 'conv-cache-1');
    await service.streamChat(request, undefined, 'conv-cache-2');

    expect(getProducts).toHaveBeenCalledTimes(1);
  });

  it('falls back to semanticSearch: undefined when building the catalog cache fails with nothing to fall back on', async () => {
    getProducts.mockRejectedValueOnce(new Error('DummyJSON unreachable'));
    const service = new AiService(baseConfig);

    await service.streamChat(request, undefined, 'conv-failure');

    expect(createProductCopilotStream).toHaveBeenCalledWith(
      expect.objectContaining({ semanticSearch: undefined }),
    );
  });
});
