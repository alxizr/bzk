import type { ProductWidgetGroup } from '@bzk/contracts';

/**
 * Deterministic totalling over the products already shown in a conversation.
 *
 * Why this is code and not a prompt instruction: asked to total a few items it
 * had already presented, the model reliably got stuck re-asking "which items
 * should I include?" -- reworded each time, so it slipped past a
 * don't-repeat-yourself rule -- for as many as 7-8 consecutive turns, and in
 * most conversations never produced a number at all. Two rounds of
 * increasingly explicit prompt wording only partly moved it: it would total
 * correctly when a need had exactly one candidate, and still stall whenever
 * several options had been shown and the user had not explicitly picked one.
 *
 * The stall is reasonable behaviour in isolation -- "which of these five shoes
 * did you mean?" is a fair question -- but it makes the feature unusable, and
 * the resolution does not actually need the user. Picking the top-ranked
 * result per need is a defensible default, and stating the assumption lets the
 * user correct it in one turn. That is a rule, so it belongs in a function.
 *
 * The model's only remaining job is to read the result out and repeat the
 * stated assumptions. It cannot get the arithmetic wrong because it does not
 * do the arithmetic.
 */

export interface TotalLineItem {
  /** The need this line answers -- the search query that produced the group. */
  need: string;
  productId: number;
  title: string;
  price: number;
}

export interface ConversationTotal {
  lineItems: TotalLineItem[];
  total: number;
  /** Needs that were searched but returned nothing, so cannot be priced. */
  skippedNeeds: string[];
}

function normalizeNeedKey(query: string | null, index: number): string {
  if (query === null) {
    return `#${index}`;
  }

  const normalized = query.replace(/\s+/g, ' ').trim().toLowerCase();
  return normalized.length > 0 ? normalized : `#${index}`;
}

function toCurrency(value: number): number {
  // Sum first, round once. Rounding per-line would compound, and not rounding
  // at all surfaces float artifacts in the reply (0.79 + 0.99 reads as
  // 1.7800000000000002), which looks like a bug in a shopping assistant.
  return Math.round(value * 100) / 100;
}

export function computeConversationTotal(
  groups: ProductWidgetGroup[],
): ConversationTotal {
  // One entry per distinct need. A later group for the same need supersedes an
  // earlier one -- re-searching "shoes" with a tighter budget means the newer
  // result set is the one the user is working from. Map.set keeps the original
  // insertion position while replacing the value, so the reply lists needs in
  // the order they first came up, which is the order the user raised them.
  const byNeed = new Map<string, { need: string; group: ProductWidgetGroup }>();

  groups.forEach((group, index) => {
    const key = normalizeNeedKey(group.query, index);
    byNeed.set(key, { need: group.query ?? key, group });
  });

  const lineItems: TotalLineItem[] = [];
  const skippedNeeds: string[] = [];
  // Found live-testing: a price refinement becomes its own need label, so
  // "sunglasses" then "under $25" produced two needs whose top result was the
  // same product, and it was billed twice ($24.99 counted into the total
  // again). One physical product is one line, no matter how many phrasings led
  // to it -- the earliest need keeps it.
  const countedProductIds = new Set<number>();

  for (const { need, group } of byNeed.values()) {
    const chosen = group.products[0];

    if (!chosen) {
      skippedNeeds.push(need);
      continue;
    }

    if (countedProductIds.has(chosen.id)) {
      continue;
    }

    countedProductIds.add(chosen.id);
    lineItems.push({
      need,
      productId: chosen.id,
      title: chosen.title,
      price: chosen.price,
    });
  }

  const total = toCurrency(
    lineItems.reduce((sum, lineItem) => sum + lineItem.price, 0),
  );

  return { lineItems, total, skippedNeeds };
}

export function buildTotalGuidance(result: ConversationTotal): string {
  if (result.lineItems.length === 0) {
    return 'No products have been shown in this conversation yet, so there is nothing to total. Say that plainly and offer to search for something -- do not invent a total and do not ask which items to include.';
  }

  const lines = result.lineItems
    .map(
      (lineItem) =>
        `- ${lineItem.need}: ${lineItem.title} at $${lineItem.price.toFixed(2)}`,
    )
    .join('\n');

  const skipped =
    result.skippedNeeds.length > 0
      ? ` These needs were searched but returned no products, so they are not priced and must be named as still unresolved: ${result.skippedNeeds.join(', ')}.`
      : '';

  return `This total was computed from the products already shown in this conversation and is correct -- present it exactly as given and do not recalculate it. For each need the first (top-ranked) product shown was used, since the user never narrowed it to one; say which item you used for each need so they can correct you, and do not ask them which items to include.\n${lines}\nTotal: $${result.total.toFixed(2)}.${skipped}`;
}
