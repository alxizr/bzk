import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  ServiceUnavailableException,
  Inject,
} from '@nestjs/common';
import { createOpenAI } from '@ai-sdk/openai';
import { generateObject } from 'ai';
import { z } from 'zod';

import type {
  ProductCopilotStreamResult,
  ProductRetrievalContext,
  SemanticSearchDependencies,
} from '@bzk/ai';
import { DEFAULT_DUMMYJSON_SELECT_FIELDS } from '@bzk/ai';
import type { ProductCard, ProductWidgetGroup } from '@bzk/contracts';
import {
  createDummyJsonClient,
  type DummyJsonClient,
} from '../../infrastructure/dummyjson/index.js';
import { APP_CONFIG, type AppConfig } from '../../common/index.js';
import { createProductCopilotStream } from '@bzk/ai';

import {
  ConversationTurnLimiter,
  ConversationTurnLimitExceededError,
} from './conversation-turn-limiter.js';
import type { AiChatRequest } from './ai.types.js';

// E4-T3 (finding H11): grounds the model's category choice in the real
// catalog vocabulary. 5 minutes is a pragmatic balance for a demo-scale app
// -- long enough to avoid a DummyJSON round trip on every chat turn, short
// enough that a catalog change is picked up without a restart.
const CATEGORY_SLUG_CACHE_TTL_MS = 5 * 60 * 1000;

// E4-T8: createDummyJsonClient accepts timeoutMs and implements abort
// internally, but nothing was passing it -- a hung DummyJSON upstream hung
// the whole chat turn. 5s is generous for a JSON API call but still bounds
// the worst case.
const DUMMYJSON_TIMEOUT_MS = 5000;

// Semantic retrieval mode (found live-testing, per explicit user request):
// ranks the catalog by relevance to the query instead of DummyJSON's literal
// substring search. Reuses the same chat model already configured for the
// conversation (gpt-5.4-mini or gpt-5.4-nano -- the assignment's allowed-
// model list has no embedding model in it, so ranking asks that same chat
// model to score candidates directly rather than embedding the catalog and
// ranking by cosine similarity). Longer TTL than the category cache -- this
// only caches the product list itself (a single cheap DummyJSON call), not
// anything OpenAI-priced, but there is still no reason to refetch it every 5
// minutes for a catalog that essentially never changes locally.
const CATALOG_CACHE_TTL_MS = 30 * 60 * 1000;

const relevanceResponseSchema = z.object({
  matches: z.array(
    z.object({
      id: z.number(),
      score: z.number().min(0).max(1),
    }),
  ),
});

type RelevanceScoringModel = Parameters<typeof generateObject>[0]['model'];

// The model is asked to score meaning, not text overlap -- the same
// distinction the old embedding text deliberately made by never including
// price, and the same bug class this guards against ("belt" literally
// matching a watch strap description). Products the model considers
// irrelevant are simply omitted rather than scored explicitly; a missing id
// is treated as score 0 by rankBySemanticSimilarity.
async function scoreProductRelevance(
  model: RelevanceScoringModel,
  queryText: string,
  candidates: ProductCard[],
): Promise<Map<number, number>> {
  const catalogLines = candidates
    .map(
      (product) =>
        `${product.id}: ${product.title} -- ${product.description} (${product.category})`,
    )
    .join('\n');

  const { object } = await generateObject({
    model,
    schema: relevanceResponseSchema,
    prompt: [
      `User is looking for: "${queryText}"`,
      '',
      'Catalog (id: title -- description (category)):',
      catalogLines,
      '',
      'Score how well each product genuinely matches what the user is looking' +
        ' for, from 0.0 (unrelated) to 1.0 (exactly it). Judge meaning, not' +
        ' shared words -- e.g. a "belt" search should not score a watch highly' +
        ' just because its description mentions a leather belt strap. Only' +
        ' include a product if you would confidently show it to the user as a' +
        ' real match (score 0.5 or higher); omit everything else rather than' +
        ' scoring it low.',
    ].join('\n'),
  });

  return new Map(object.matches.map((match) => [match.id, match.score]));
}

@Injectable()
export class AiService {
  private readonly logger = new Logger(AiService.name);
  private readonly catalog: DummyJsonClient;
  private readonly turnLimiter = new ConversationTurnLimiter();
  private categorySlugCache: { slugs: string[]; fetchedAt: number } | null =
    null;
  private catalogCache: { entries: ProductCard[]; fetchedAt: number } | null =
    null;

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {
    this.catalog = createDummyJsonClient({
      baseUrl: config.dummyjsonBaseUrl,
      timeoutMs: DUMMYJSON_TIMEOUT_MS,
    });
  }

  async streamChat(
    request: AiChatRequest,
    // E4-T7 (finding C5): passed explicitly by the caller (derived
    // server-side from the persisted transcript) rather than read off
    // `request` -- the request body no longer carries a context field at all.
    context: ProductRetrievalContext | undefined,
    // E6-T11 (finding H13): the caller's resolved conversation id (already
    // defaulted via randomUUID() for a brand-new conversation in
    // ai.controller.ts) rather than `request.conversationId`, which is
    // undefined for that same brand-new-conversation case.
    conversationId: string,
    // Every product group already shown in this conversation, derived
    // server-side alongside `context`. What a {"kind":"total"} tool call sums
    // over; empty for a brand-new conversation, which is answered honestly
    // rather than guessed at.
    priorProductGroups: ProductWidgetGroup[] = [],
  ): Promise<ProductCopilotStreamResult> {
    if (!this.config.openAiApiKey) {
      throw new ServiceUnavailableException(
        'OpenAI API key is not configured.',
      );
    }

    // Checked before any OpenAI/DummyJSON work happens below -- exceeding
    // the ceiling must make zero external calls, not just skip the final
    // OpenAI request.
    try {
      this.turnLimiter.recordTurn(conversationId);
    } catch (error) {
      if (error instanceof ConversationTurnLimitExceededError) {
        this.logger.warn(error.message);
        throw new HttpException(error.message, HttpStatus.TOO_MANY_REQUESTS);
      }

      throw error;
    }

    const model = createOpenAI({ apiKey: this.config.openAiApiKey })(
      this.config.openAiModel,
    );

    // Semantic ranking is the only text-retrieval strategy. Undefined when the
    // catalog cache could not be built, which falls back to DummyJSON's own
    // literal search for this turn rather than failing it.
    const semanticSearch = await this.buildSemanticSearchDependencies(model);

    return createProductCopilotStream({
      model,
      messages: request.messages,
      catalog: this.catalog,
      context,
      // E6-T2 (finding C5): no `options` here -- retrieval always uses the
      // fixed server-side defaults now (see ai.dto.ts's comment on the
      // removed field for why).
      categorySlugs: await this.getCategorySlugs(),
      semanticSearch,
      priorProductGroups,
    });
  }

  private async getCategorySlugs(): Promise<string[]> {
    const now = Date.now();

    if (
      this.categorySlugCache &&
      now - this.categorySlugCache.fetchedAt < CATEGORY_SLUG_CACHE_TTL_MS
    ) {
      return this.categorySlugCache.slugs;
    }

    try {
      const slugs = await this.catalog.getCategoryList();
      this.categorySlugCache = { slugs, fetchedAt: now };
      return slugs;
    } catch (error) {
      // A stale-but-present cache is still better than no grounding at all;
      // only fall back to an empty list (prompt omits the constraint
      // entirely) if nothing has ever been fetched successfully.
      this.logger.warn(
        `Failed to fetch DummyJSON category list; ${this.categorySlugCache ? 'serving stale cache' : 'proceeding without category grounding'}.`,
        error instanceof Error ? error.stack : undefined,
      );
      return this.categorySlugCache?.slugs ?? [];
    }
  }

  // Returns undefined (rather than throwing) whenever semantic ranking isn't
  // actually available this turn -- missing key, or a catalog fetch that
  // failed with no prior cache. executeProductRetrievalRequest treats a
  // missing semanticSearch dependency as "use DummyJSON's own literal search",
  // so the turn still succeeds, just with weaker retrieval.
  private async buildSemanticSearchDependencies(
    model: RelevanceScoringModel,
  ): Promise<SemanticSearchDependencies | undefined> {
    if (!this.config.openAiApiKey) {
      return undefined;
    }

    const catalog = await this.getCatalogProducts();
    if (catalog.length === 0) {
      return undefined;
    }

    return {
      catalog,
      scoreRelevance: (queryText, candidates) =>
        scoreProductRelevance(model, queryText, candidates),
    };
  }

  private async getCatalogProducts(): Promise<ProductCard[]> {
    const now = Date.now();

    if (
      this.catalogCache &&
      now - this.catalogCache.fetchedAt < CATALOG_CACHE_TTL_MS
    ) {
      return this.catalogCache.entries;
    }

    try {
      // limit: 0 means "the entire catalog" (confirmed in DummyJSON's own
      // OpenAPI spec) -- safe here specifically because it is this server's
      // own fixed choice on a cached, TTL-bounded path, not a client-
      // controlled value forwarded per request (that was E6-T2's finding).
      const collection = await this.catalog.getProducts({
        limit: 0,
        skip: 0,
        select: DEFAULT_DUMMYJSON_SELECT_FIELDS,
      });

      this.catalogCache = { entries: collection.products, fetchedAt: now };
      return collection.products;
    } catch (error) {
      // A stale-but-present cache is still usable for semantic search;
      // only give up on the mode entirely (caller falls back to keyword)
      // if nothing has ever been fetched successfully.
      this.logger.warn(
        `Failed to fetch DummyJSON catalog for semantic ranking; ${this.catalogCache ? 'serving stale cache' : 'falling back to keyword search this turn'}.`,
        error instanceof Error ? error.stack : undefined,
      );
      return this.catalogCache?.entries ?? [];
    }
  }
}
