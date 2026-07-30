import { cosineSimilarity } from 'ai';

import type { ProductCard } from '@bzk/contracts';

/**
 * One catalog product plus its precomputed embedding (over
 * `${title} ${description} ${category}` -- deliberately never price; an
 * embedding represents meaning, not a numeric quantity, so price stays a
 * post-retrieval numeric filter, exactly like it already is for keyword
 * search's priceMin/priceMax).
 */
export interface CatalogEmbeddingEntry {
  product: ProductCard;
  embedding: number[];
}

/**
 * Everything semantic retrieval needs, supplied by the caller (apps/api's
 * AiService owns the actual OpenAI embedding model and the catalog cache --
 * this package stays provider-agnostic, the same way `model` is injected
 * into `createProductCopilotStream` rather than constructed here).
 */
export interface SemanticSearchDependencies {
  catalogEmbeddings: CatalogEmbeddingEntry[];
  embedQuery: (text: string) => Promise<number[]>;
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
 * Raised 0.25 -> 0.35 after a user reported the product panel disagreeing
 * with the reply. The cause was this floor: asked for "hats" (DummyJSON has
 * none), ranking returned ten items including an eyeshadow palette, a
 * drinking glass and a motorcycle, all of which cleared 0.25. The model
 * correctly disowned them in prose while `ProductStage` rendered them as
 * results -- so the text said "no hats" next to ten confident product cards.
 *
 * 0.35 is measured, not guessed. Cosine similarity of the top match against
 * this catalog with text-embedding-3-small:
 *
 *   genuine match      "sunglasses" 0.642 · "fragrance for a woman" 0.509
 *                      "laptop" 0.437 · "footwear for running" 0.426
 *                      "shirt" 0.409 · "skin cream" 0.402
 *   nothing to find    "pants" 0.340 · "jet ski" 0.323 · "hat" 0.250
 *
 * The two populations separate cleanly either side of 0.35. It also drops the
 * weak tail on queries that DO match: "sunglasses" ranks five real sunglasses
 * at 0.42-0.64 and then decays to 0.258 by tenth place, which is where the
 * junk was coming from, and it rejects near-miss traps such as "Ice Cream"
 * (0.324) for "skin cream".
 *
 * The deliberate cost: very vague mood queries ("something cozy for a cold
 * winter night", top match 0.323) now return nothing instead of a loose
 * association. That is the honest answer -- this catalog has no cozy-winter
 * item -- and it correctly narrows semantic mode's value to what it actually
 * does better than literal search: paraphrase and synonym queries like
 * "fragrance for a woman" or "footwear for running", which substring matching
 * cannot serve at all.
 */
const MIN_SIMILARITY_SCORE = 0.35;
const DEFAULT_TOP_N = 10;

/**
 * Ranks the whole cached catalog by embedding similarity to `queryText`,
 * rather than calling any DummyJSON search/category endpoint -- semantic
 * mode intentionally bypasses literal substring matching entirely, since
 * that's the mechanism behind bugs like "belt" matching a watch strap.
 */
export async function rankBySemanticSimilarity(
  queryText: string,
  dependencies: SemanticSearchDependencies,
  topN: number = DEFAULT_TOP_N,
): Promise<SemanticMatch[]> {
  if (dependencies.catalogEmbeddings.length === 0) {
    return [];
  }

  const queryEmbedding = await dependencies.embedQuery(queryText);

  return dependencies.catalogEmbeddings
    .map((entry): SemanticMatch => ({
      product: entry.product,
      score: cosineSimilarity(queryEmbedding, entry.embedding),
    }))
    .filter((match) => match.score >= MIN_SIMILARITY_SCORE)
    .sort((left, right) => right.score - left.score)
    .slice(0, topN);
}

/**
 * The exact text embedded for each catalog product -- exported so the
 * caller building the catalog-embedding cache (apps/api's AiService) embeds
 * the identical string shape this module ranks against.
 */
export function buildProductEmbeddingText(product: ProductCard): string {
  return `${product.title} ${product.description} ${product.category}`;
}
