import type { ProductCard } from '@bzk/contracts';

/**
 * Everything semantic retrieval needs, supplied by the caller (apps/api's
 * AiService owns the actual OpenAI chat model call -- this package stays
 * provider-agnostic, the same way `model` is injected into
 * `createProductCopilotStream` rather than constructed here).
 *
 * There is deliberately no embedding model anywhere in this dependency shape.
 * The assignment's allowed-model list (gpt-5.4-mini, gpt-5.4-nano) names two
 * chat-completion models and no embedding model, so ranking is done by asking
 * the already-configured chat model to score each candidate's relevance to
 * the query directly, via `scoreRelevance`, rather than by embedding the
 * catalog once and ranking with cosine similarity.
 */
export interface SemanticSearchDependencies {
  catalog: ProductCard[];
  scoreRelevance: (
    queryText: string,
    candidates: ProductCard[],
  ) => Promise<Map<number, number>>;
}

export interface SemanticMatch {
  product: ProductCard;
  score: number;
}

/**
 * The floor below which a match is treated as noise and dropped entirely, so
 * a need the catalog does not carry returns nothing rather than the "least
 * bad" unrelated products dressed up as results.
 *
 * This floor is a prompted threshold, not a measured one: `scoreRelevance`
 * instructs the model that 0.5 means "confident enough to show the user as a
 * genuine match," so 0.5 is the natural cut line for the model's own scale,
 * the same way 0.35 was the measured cut line for cosine similarity in the
 * embedding-based version this replaced.
 */
const MIN_RELEVANCE_SCORE = 0.5;
const DEFAULT_TOP_N = 10;

/**
 * Ranks the whole cached catalog by model-judged relevance to `queryText`,
 * rather than calling any DummyJSON search/category endpoint -- semantic
 * mode intentionally bypasses literal substring matching entirely, since
 * that's the mechanism behind bugs like "belt" matching a watch strap.
 */
export async function rankBySemanticSimilarity(
  queryText: string,
  dependencies: SemanticSearchDependencies,
  topN: number = DEFAULT_TOP_N,
): Promise<SemanticMatch[]> {
  if (dependencies.catalog.length === 0) {
    return [];
  }

  const scores = await dependencies.scoreRelevance(
    queryText,
    dependencies.catalog,
  );

  return dependencies.catalog
    .map((product): SemanticMatch => ({
      product,
      score: scores.get(product.id) ?? 0,
    }))
    .filter((match) => match.score >= MIN_RELEVANCE_SCORE)
    .sort((left, right) => right.score - left.score)
    .slice(0, topN);
}
