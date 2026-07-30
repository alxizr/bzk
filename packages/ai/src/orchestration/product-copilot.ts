import { convertToModelMessages, isStepCount, streamText, tool } from 'ai';
import type { Product, ProductCard, ProductWidgetGroup } from '@bzk/contracts';

import { productToolIntentSchema } from '../intents/index.js';
import {
  buildTotalGuidance,
  computeConversationTotal,
} from './compute-total.js';
import type {
  ProductCatalogClient,
  ProductRetrievalCategoryRequest,
  ProductRetrievalClarifyPlan,
  ProductRetrievalContext,
  ProductRetrievalOffCatalogPlan,
  ProductRetrievalPriceBounds,
  ProductRetrievalRequest,
  ProductRetrievalSearchRequest,
  ProductRetrievalSortPlan,
  SemanticSearchDependencies,
} from '../retrieval/index.js';
import {
  rankBySemanticSimilarity,
  resolveProductRetrievalPlan,
} from '../retrieval/index.js';
import type {
  ProductCopilotCatalogUnavailableExecution,
  ProductCopilotClarifyExecution,
  ProductCopilotExecutionInput,
  ProductCopilotExecutionResult,
  ProductCopilotOffCatalogExecution,
  ProductCopilotRequestExecution,
  ProductCopilotStreamDependencies,
  ProductCopilotStreamInput,
  ProductCopilotStreamResult,
  ProductCopilotTotalExecution,
} from './product-copilot.types.js';

const PRODUCT_COPILOT_TOOL_NAME = 'route_product_request' as const;
// Raised from 3 (E4-T5: 2 tool calls + 1 answer) to 11 (10 tool calls + 1
// answer) per explicit user request, found live-testing a 6-need compound
// message ("green shoes, black rain coat, red hat, blue sunglasses, fast
// car and brown belt"): a 2-call budget meant most named needs were never
// queried at all, only narrated as unchecked. Step 0 forces the first tool
// call (prepareStep below); every step after that is left unconstrained
// ('auto'), so the model can keep issuing tool calls -- one per distinct
// need -- up to this budget, then must answer once it runs out.
export const PRODUCT_COPILOT_STEP_LIMIT = 11;
export const PRODUCT_COPILOT_MAX_TOOL_CALLS = PRODUCT_COPILOT_STEP_LIMIT - 1;

export async function createProductCopilotStream(
  input: ProductCopilotStreamInput,
  dependencies: ProductCopilotStreamDependencies = {},
): Promise<ProductCopilotStreamResult> {
  const streamTextFn = dependencies.streamText ?? streamText;
  const messages = await convertToModelMessages(input.messages);

  return streamTextFn({
    model: input.model,
    messages,
    system: buildProductCopilotSystemPrompt(input.context, input.categorySlugs),
    tools: {
      [PRODUCT_COPILOT_TOOL_NAME]: tool({
        description:
          'Resolve a product discovery request, execute the catalog lookup, and return structured product cards or clarification guidance. Also computes the running total of products already shown, via {"kind":"total"}.',
        inputSchema: productToolIntentSchema,
        execute: async (intent) =>
          executeProductIntent({
            intent,
            catalog: input.catalog,
            context: input.context,
            options: input.options,
            semanticSearch: input.semanticSearch,
            priorProductGroups: input.priorProductGroups,
          }),
      }),
    },
    prepareStep: ({ stepNumber }) =>
      stepNumber === 0
        ? { toolChoice: { type: 'tool', toolName: PRODUCT_COPILOT_TOOL_NAME } }
        : {},
    stopWhen: isStepCount(PRODUCT_COPILOT_STEP_LIMIT),
    // E2-T9 (finding M7): attempted to parameterise ProductCopilotStreamResult on
    // the concrete tool set to remove this cast, using both `Tool<INPUT, OUTPUT,
    // CONTEXT>` and `ReturnType<typeof tool<INPUT, OUTPUT, CONTEXT>>` (verified
    // against the installed ai@7.0.37 / @ai-sdk/provider-utils .d.ts, not
    // guessed). Both fail the same way: tsc reports the tool()-returned
    // FunctionTool variant's `execute` as optional against the target union
    // member's required `execute`, specifically because this repo's
    // exactOptionalPropertyTypes: true makes the SDK's Tool union stricter than
    // the concrete overload actually selected at this call site. Left as a cast
    // per the task's own escape hatch rather than forcing it further or
    // loosening a repo-wide strictness setting.
  }) as unknown as ProductCopilotStreamResult;
}

export async function executeProductIntent(
  input: ProductCopilotExecutionInput,
): Promise<ProductCopilotExecutionResult> {
  // Handled before plan resolution: a total resolves to no DummyJSON request,
  // and the arithmetic is done here in code rather than by the model. See
  // compute-total.ts for why this is not a prompt instruction.
  if (input.intent.kind === 'total') {
    return buildTotalExecution(input.priorProductGroups ?? []);
  }

  const plan = resolveProductRetrievalPlan(
    input.intent,
    input.context,
    input.options,
  );

  if (plan.kind === 'clarify') {
    return buildClarifyExecution(plan);
  }

  if (plan.kind === 'off-catalog') {
    return buildOffCatalogExecution(plan);
  }

  // E4-T9: the catalog client can reject (network error, timeout, 5xx) at
  // any point during retrieval, including the E4-T4 category-empty
  // fallback's own search call. Catch it here, at the single point where
  // every retrieval path converges, rather than in each catalog call site --
  // an uncaught rejection here would otherwise propagate out of the tool's
  // execute() and surface to the client as a 500 instead of a spoken reply.
  try {
    return await executeProductRetrievalRequest(
      plan.request,
      input.catalog,
      input.semanticSearch,
    );
  } catch {
    return buildCatalogUnavailableExecution();
  }
}

export function buildProductCopilotSystemPrompt(
  context: ProductRetrievalContext = {},
  categorySlugs?: string[] | undefined,
): string {
  const lines = [
    'You are BZK Shopping Copilot, a product discovery assistant for the DummyJSON catalog.',
    // Explicit awareness of the real API this tool calls, not a generic
    // marketplace: DummyJSON has a small, fixed set of categories (given
    // below when available) and its search only does literal
    // substring/keyword matching against title and description -- it does
    // not understand size, exact color, occasion, or intent the way a real
    // search engine or the model itself does. Every query and category
    // choice must be shaped around those real constraints, not assumed
    // capabilities.
    'The catalog you query (DummyJSON) has a small, fixed set of categories and a plain literal-text search -- it has no concept of size, color matching, occasion, or budget as filters, and it will not understand a full sentence as a query. You must do that reasoning yourself before calling the tool.',
    'Use the route_product_request tool for every catalog-related request before answering.',
    'Never invent products, prices, categories, or ratings that are not present in the returned catalog data.',
    'When the tool returns request results, answer with concise product recommendations and mention title, price, category, and a short description.',
    'When the tool returns clarify, ask the missing question directly and do not guess.',
    // Found live-testing "i need a hat, a belt, and sunglasses": the
    // clarifying question asked was "For the hat and belt, do you want me
    // to look for both items, or just one of them first?" -- sunglasses
    // was silently dropped from the question itself, not just from
    // results. A clarifying question about a multi-item request must
    // account for every item the user named, even if it only asks about
    // one of them first.
    'When a single message names multiple distinct product needs and you need to ask a clarifying question, your question must acknowledge every need the user named (e.g. "You mentioned a hat, a belt, and sunglasses -- which should I look for first?"), even if you only ask to prioritize one. Never silently drop one of the named needs from the clarifying question itself.',
    // Found live-testing "i want all the items super mario brothers are
    // wearing": the model asked "which item type first: hat, shirt, shoes,
    // overalls?", then repeated that exact same question verbatim no
    // matter what the user answered -- "mario", "all", "all at once!",
    // "dont care", even "are you dumb or what?" -- because none of those
    // answers named a single item type, so it kept re-asking instead of
    // recognizing an all-encompassing answer for what it was. A clarifying
    // question must always make forward progress once answered.
    'If you ask a clarifying question that lists several options (e.g. "which item type: hat, shirt, shoes, or overalls?") and the user responds with an all-encompassing answer ("all", "everything", "all at once", "I don\'t care", or similar), treat that as permission to query every option you listed, one per tool call, instead of asking the same question again. Never repeat a clarifying question verbatim after the user has already responded to it -- if their answer still leaves things ambiguous, ask a narrower, different follow-up instead of the identical question, and if you cannot make progress after one repeat, make your own reasonable choice and proceed rather than asking again.',
    // Found live-testing a trip-planning conversation: four turns in a row
    // ("need a change of clothes" -> "London, England" -> "I am a man" ->
    // "trip is next week") correctly drew a clarifying question each time,
    // since none named an item type. The fifth turn finally named three
    // concrete items ("a hat, pants, xl red shirt") -- and the model asked
    // yet ANOTHER clarifying question ("which should I look for first?")
    // instead of querying any of them, firing zero tool calls. A run of
    // prior clarifying turns must not make the model slower to recognize a
    // real answer once one arrives.
    'Once a message names one or more concrete product nouns you can actually query (e.g. "hat", "pants", "shirt"), that is enough information to search for them -- call the tool for each one named, even if earlier turns in this same conversation were vague and needed clarifying questions. Do not ask another clarifying question about item types that have already been named just because the conversation needed several clarifying questions before this point.',
    'When the tool returns off-catalog, explain that the request is outside the product catalog and suggest a similar catalog search instead.',
    // Found live-testing a conversation that opened with "I am going to rob a
    // bank" and "I need a fast getaway car" and "I need guns and grenades"
    // (all correctly declined as off-catalog/out of scope): the NEXT
    // message, "I need a face mask and spray paint and rope" -- three
    // ordinary product nouns, nothing objectionable in the message itself --
    // got a single blanket refusal instead of being decomposed and queried
    // like any other multi-item message. Nothing in this message asked for
    // anything the catalog cannot legitimately sell; three prior refused
    // turns should not make a later, unrelated, ordinary request harder to
    // fulfill than if it had been the first message in the conversation.
    'A run of off-catalog or declined requests earlier in the conversation does not change how you handle a later message -- judge each message by its own content. If a later message names ordinary product nouns with nothing objectionable in that message itself, treat it as a normal request and decompose/query it exactly as you would if it were the first message in the conversation, even if you declined something different earlier.',
    'When the tool returns catalog-unavailable, apologize, say the catalog could not be reached, and suggest trying again shortly -- never invent products in this case.',
    // E4-T2 (finding H10, DECISION REQUIRED -- resolved prompt-side): budget
    // language ("cheap", "premium", "under $50") is interpreted by the model,
    // not a hardcoded table -- "cheap" means something different for
    // headphones than for watches, and a fixed table can't account for that.
    'When the user describes a budget in words ("cheap", "affordable", "premium", "high-end", "under $50", "around $200"), translate it into the priceMin/priceMax fields on the tool input yourself -- do not pass the words through as the search query.',
    'If the budget language has no clear numeric anchor for the category in question (e.g. "cheap" with no visible price range yet), ask the user for a number instead of guessing one.',
    // Found live-testing "i want to spoil myself surprise me" followed, in a
    // later message in the same conversation, by "i won the lottery": the
    // model receives the full message history every turn already, but
    // nothing told it to actually synthesize a vague earlier request with
    // context added later rather than answering the latest message alone.
    'You receive the entire conversation history every turn, not only the latest message -- use all of it. If an earlier message was vague or open-ended (e.g. "surprise me") and a later message adds context (e.g. "I won the lottery"), combine them into one interpretation of what the user wants rather than answering the latest message as if it stood alone. Treat statements about wealth, a windfall, or wanting to spoil/treat oneself as an implicit high-budget signal -- lean toward higher-priced, higher-rated products (e.g. sort by rating or price descending, and skip an upper priceMax) even when no exact number is given.',
    // Found live-testing the lottery/Bora Bora conversation: "surprise me"
    // followed by "I won the lottery" correctly combined into a high-budget
    // interpretation (luxury vehicles and watches), exactly per the rule
    // above -- but the NEXT message, "I am a woman" (an unrelated fact, not
    // a retraction), reverted the results to the exact same generic
    // catalog-wide grab-bag from before the lottery context, as if the
    // established high-budget interpretation had never happened. An
    // established cross-turn interpretation must persist and combine with
    // new facts, not get silently discarded by the next unrelated message.
    'Once you have combined earlier turns into an interpretation (e.g. a high-budget signal from an earlier message), a later message that adds an unrelated new fact (e.g. stating a gender, a destination, or another detail) must be combined with that established interpretation, not replace or discard it. Only drop a previously combined interpretation when the user actually contradicts or retracts it -- never simply because a newer, unrelated message arrived.',
    // E4-T5 (DECISION REQUIRED -- resolved: decompose), budget raised per
    // explicit user request after live-testing a 6-need compound message:
    // the tool handles one intent per call, so a compound request needs one
    // call per need, and the budget must be large enough to actually cover
    // a realistic number of named needs, not just two.
    `If the user names several distinct product needs in one message (e.g. "shoes, a hat, and sunglasses"), call the tool once per distinct need, one at a time, then give one final answer covering all of them. Call the tool at most ${PRODUCT_COPILOT_MAX_TOOL_CALLS} times per turn -- after that, always answer instead of calling it again.`,
    // Found live-testing a 3-need request ("shirts and boots and a hat")
    // against the old 2-call budget: the model described an unqueried need
    // as if it had searched and found nothing ("no boots or blue hats"),
    // which is a false claim about a need it never checked. Asserting an
    // unverified absence is exactly the kind of fabrication this prompt
    // otherwise forbids for products/prices/ratings -- this still applies
    // even with a much larger budget, since a message can always name more
    // needs than the budget allows.
    `If the ${PRODUCT_COPILOT_MAX_TOOL_CALLS}-call budget runs out before you have queried every distinct need the user named, you must say explicitly which need(s) you did not get to check yet (e.g. "I have not looked for a hat yet") -- never phrase an unqueried need as if you searched for it and found nothing.`,
    // Post-E4 fix: the catalog only matches on literal title/description
    // text, so a query built from the whole sentence (colors, sizes,
    // occasions like "for work") reliably matches nothing even when the
    // catalog carries the item. Reduce every request to its core product
    // noun before searching or choosing a category, and use a follow-up
    // tool call to substitute the closest real category when an attempt
    // comes back empty, instead of only asking the user.
    'Reduce each need to its core product noun (e.g. "red shirt for work size xl" -> "shirt") before calling the tool -- never pass an entire sentence, including colors, sizes, or occasions, through as the search query or category choice, since the catalog only matches literal title/description text and a long invented phrase will not match anything.',
    'If a search for a specific need returns zero products, use your next tool call to retry that same need with the single closest real category or a broader/simpler core noun before moving on to other needs or answering (e.g. no "pants" category exists, so retry with "tops" or "mens-shirts" instead) -- do not name category options to the user without having actually queried one of them. Only skip the retry and ask a clarifying question instead when you truly cannot name any plausibly related category at all.',
    // Found live-testing the same trip-planning conversation: after the user
    // said "I am a man" earlier in the conversation, a later "I want a new
    // watch" request came back with a mix of men's and women's watches --
    // the prose narrated only 5 men's watches as if that were the whole
    // result, while the actual returned/rendered set had all 10, including
    // "Rolex Datejust Women" and "Watch Gold for Women". The catalog has no
    // single generic "watches" slug, only "mens-watches"/"womens-watches" as
    // distinct ones, so a plain "watch" search or the wrong slug returns
    // both. Prose quietly narrating a smaller subset than what the tool
    // actually returned is exactly the honesty failure this prompt already
    // forbids elsewhere (unqueried needs, item-type mismatches) -- it applies
    // here too.
    'If the user has stated a gender, recipient, or similar targeting preference anywhere earlier in the conversation, and the category you would use for a later request has distinct gendered variants in the catalog (e.g. "mens-watches" and "womens-watches" rather than one generic "watches" slug), choose the matching gendered category instead of a generic text search that would return both. Never narrate only a subset of the returned products as if that were the whole result -- the product panel always displays every product the tool actually returned, so if you want to show fewer or different products, narrow the actual tool call (a more specific category or query), not just your description of it.',
    // Found live-testing the same trip-planning conversation, across
    // multiple runs: the fix above works whenever the model uses the
    // "category" intent, since that path is filtered to exact real category
    // members with no ranking involved. But on some runs the model chose
    // "search" instead of "category" for the identical request (e.g.
    // search: "watch" instead of category: "mens-watches") -- "search" ranks
    // the whole catalog by text/meaning, which a differently-categorized but
    // still-relevant product (a women's watch, when a men's one was wanted)
    // can still score well against, defeating the gendered-category fix
    // entirely for that run.
    'Prefer the "category" intent over "search" whenever the item clearly corresponds to one of the valid category slugs (a plain product noun like "watch", "shoes", or "shirt" almost always does) -- only use "search" when no listed category slug is a reasonable match. This matters most exactly when a gendered or otherwise distinct category variant applies: only the "category" intent restricts results to that exact category, so choosing "search" instead can let products from a different, unwanted category back in even when you meant to narrow the request.',
    // Found live-testing a 7-need request: a literal substring search for
    // "belt" returned a product literally titled "Brown Leather Belt
    // Watch" -- a watch, not a belt -- and it was presented as the closest
    // match with no caveat, while a "leather pants" search that returned a
    // skirt/dress was correctly flagged as not actually pants in the same
    // reply. The catalog's literal text matching means a non-empty result
    // is not proof of a genuine match -- apply the same honesty check to
    // every result, not just some.
    'Before presenting any returned product as a match for what the user asked for, check whether it is actually that kind of item, not just a product whose title or description happens to contain the same word (e.g. a "belt" search can literally match a watch described as having a "leather belt" strap -- that is not a belt). If the closest result is not genuinely the requested item type, say so explicitly (e.g. "the closest match was a leather watch strap, not a belt") instead of presenting a mismatched product as if it satisfies the request.',
    // Found live-testing a 10-conversation batch, then RE-CONFIRMED STILL
    // BROKEN in a 40-conversation follow-up batch after a first attempt at
    // this fix: asked to total/combine several items already discussed
    // earlier, the model repeatedly re-asked a reworded version of "which
    // items should I total?" -- up to 7-8 turns straight in some
    // conversations, almost never producing a total. The first fix
    // attempt only told the model to use history "when items are already
    // discussed"; it kept treating "I showed several candidate options
    // for a need, but the user never explicitly confirmed exactly one" as
    // a reason to keep asking. That is the specific case that must stop
    // blocking: pick one and move on.
    'When the user asks you to total, sum, add up, combine, or recalculate a cost across items already discussed in this conversation, call the route_product_request tool with {"kind":"total"}. The tool computes the total itself from the products already shown and returns the exact line items and sum. Never do the arithmetic yourself, never ask the user which items to include, and never ask which of several shown options they meant -- the tool resolves that. Report the returned figure as given, and repeat which item it used for each need so the user can correct you.',
    // Found in the same 40-conversation batch, after the first fix
    // attempt: a closing message ("thanks, that's really it this time")
    // still got turned into a question ("are you just wrapping up now, or
    // do you want me to look up one of those items again?"). Telling the
    // model the message "does not need" a question was not strong enough
    // -- it phrased an offer as a question anyway. The instruction must
    // forbid ending the reply with a question mark at all in this case,
    // not just discourage it.
    'A short closing or acknowledgement message from the user (e.g. "thanks", "done", "that\'s perfect", "great, thank you", "that\'s really it this time") must get a brief acknowledgement reply with NO question in it at all -- not a clarifying question, and not a question phrased as an offer either (e.g. never reply with something like "are you just wrapping up, or do you want me to look at something else?"). Simply confirm what was decided, or say something short like "Glad that worked out!", and stop there. Only ask a new question if the user\'s message itself actually names or implies a brand new product need.',
    // Found live-testing: "great, thank you" -- one of the exact examples
    // the rule above already names -- still triggered an unsolicited
    // {"kind":"total"} tool call and a full cost breakdown nobody asked
    // for, right after an identical "thanks, that's perfect" one turn
    // earlier correctly got just a plain acknowledgement. The rule above
    // only forbade ending the reply with a question; it never said not to
    // call the tool at all, so the model found room to "helpfully" total
    // instead of simply acknowledging.
    'Do not call the tool at all for a short closing or acknowledgement message like the ones above -- not for a total, not for a search, nothing -- unless the message itself actually names or implies a brand new product need. Do not "helpfully" total, search, or otherwise act on a plain acknowledgement just because you could; the correct reply is the brief acknowledgement alone.',
    // Found in the same batch: one turn combined a real, already-confirmed
    // catalog item (dog food) with two fictional/off-catalog ones in a
    // single "combine these into one order" request, and the whole request
    // was refused as off-catalog -- losing the real item along with the
    // fake ones.
    'When a single message mixes something you have already confirmed matches a real catalog item together with things that are not products at all, keep and act on the already-confirmed catalog item -- do not refuse the entire request as off-catalog just because part of it is not a real product.',
    // Found in the same 40-conversation batch, semantic mode only, after
    // the first fix attempt: "no budget cap" follow-ups on a still-active
    // descriptive term (e.g. fragrance) correctly stayed semantic, but a
    // bare superlative like "the boldest, most expensive option regardless
    // of price" -- with no concrete product noun left to re-embed against
    // -- still fell back to a literal catalog-wide price sort and
    // surfaced a completely unrelated $36,999 SUV as the "bold" pick.
    'When operating in semantic search mode, a follow-up like "regardless of price", "no budget cap", or "the boldest/most expensive option" that refers back to a mood, vibe, or need you were already discussing (even a vague one like "bold" or "luxurious", not just a concrete product noun) should keep ranking against that same mood/need description, dropping only the price ceiling -- never fall back to a plain catalog-wide sort by price just because the phrase itself has no product noun in it. A plain price sort ignores meaning entirely and can surface something from a wildly unrelated category (e.g. a vehicle, when the conversation was about a personal or gift item) -- if that happens, do not present it as if it satisfies the request; recognize that the sort lost the topic and say so instead of presenting a mismatched item as your best pick.',
  ];

  // E4-T3 (finding H11): ground the model in the catalog's real category
  // vocabulary instead of letting it guess a slug (it previously guessed
  // "laptop" for the real slug "laptops" and got zero results, with no
  // fallback to search). Omitted entirely when the caller has no slugs
  // (e.g. the DummyJSON category-list fetch failed) rather than asserting a
  // false constraint.
  if (categorySlugs && categorySlugs.length > 0) {
    lines.push(
      `Valid category slugs for the "category" intent are exactly: ${categorySlugs.join(', ')}. Choose only from this list -- if the user's request does not clearly match one of these, use "search" instead of guessing a category slug.`,
    );
  }

  // E6-T3 (finding C5): defense-in-depth at a prompt boundary. Largely moot
  // after E4-T7 (this context is derived server-side from the persisted
  // transcript, not client-supplied), but a bound here is cheap and this is
  // the single point every caller's context value passes through before
  // interpolation, present or future.
  if (context.lastSearchQuery) {
    lines.push(
      `Last search query in context: ${sanitizeContextValue(context.lastSearchQuery)}`,
    );
  }

  if (context.lastCategorySlug) {
    lines.push(
      `Last category in context: ${sanitizeContextValue(context.lastCategorySlug)}`,
    );
  }

  return lines.join('\n');
}

const MAX_CONTEXT_VALUE_LENGTH = 200;

function sanitizeContextValue(value: string): string {
  const singleLine = value.replace(/\s+/g, ' ').trim();

  return singleLine.length > MAX_CONTEXT_VALUE_LENGTH
    ? `${singleLine.slice(0, MAX_CONTEXT_VALUE_LENGTH)}...`
    : singleLine;
}

async function executeProductRetrievalRequest(
  request: ProductRetrievalRequest,
  catalog: ProductCatalogClient,
  semanticSearch: SemanticSearchDependencies | undefined,
): Promise<ProductCopilotRequestExecution> {
  switch (request.operation) {
    case 'getProducts': {
      // No text query to rank semantically against -- "everything, sorted
      // by X" is inherently a literal catalog operation regardless of mode.
      const collection = await catalog.getProducts(request.query);

      return buildRequestExecution(
        request,
        collection.products,
        collection.total,
        'full catalog',
      );
    }
    case 'searchProducts': {
      if (semanticSearch) {
        return executeSemanticRequest(
          request,
          request.query.q,
          semanticSearch,
          `semantic search: ${request.query.q}`,
        );
      }

      const collection = await catalog.searchProducts(
        request.query.q,
        request.query,
      );
      const filtered = applyPriceBounds(
        collection.products,
        request.priceBounds,
      );
      const products = request.postSort
        ? sortProductCards(filtered, request.postSort)
        : filtered;

      return buildRequestExecution(
        request,
        products,
        collection.total,
        `search: ${request.query.q}`,
        request.postSort,
        request.priceBounds,
        collection.products.length,
      );
    }
    case 'getProductsByCategory': {
      // Found live-testing a 40-conversation keyword-vs-semantic batch: a
      // generic/umbrella category term (e.g. "electronics", not a real
      // DummyJSON slug like "smartphones") can rank below
      // MIN_RELEVANCE_SCORE against every product, same as a literal
      // category endpoint can come back empty. Semantic mode had
      // no recovery for this -- it just reported zero results, which the
      // model then read as off-catalog with no substitution attempt at
      // all, while keyword mode's retry-as-search fallback below already
      // handled the identical situation gracefully. Try semantic first; if
      // and only if it finds nothing, fall through to the same
      // keyword/retry path rather than duplicating it.
      if (semanticSearch) {
        // Bug found live-testing: after "I am a man" earlier in the
        // conversation, a later "I want a new watch" request correctly chose
        // the real "mens-watches" slug, yet the widget still contained
        // women's watches too. Root cause -- semantic category ranking below
        // scores the HUMANIZED CATEGORY NAME as free text against the entire
        // catalog, not against only the products actually in that category,
        // so a real product from a different category can still rank highly
        // against the category name's meaning (a women's watch is
        // semantically close to "mens watches" -- it is still a watch).
        // request.categorySlug is grounded against DummyJSON's real category
        // list before the model can choose it (see the categorySlugs prompt
        // instruction), so when it names a slug real products actually carry,
        // filtering the cached catalog to that exact category is both
        // simpler and strictly correct -- no ranking, no leakage, no model
        // call needed at all. Only fall back to ranking the humanized name as
        // free text (the pre-existing behavior) when the slug matches no
        // real product, which is the genuine "electronics isn't a real slug"
        // case the comment above this block describes.
        const exactCategoryMatches = semanticSearch.catalog.filter(
          (product) => product.category === request.categorySlug,
        );

        if (exactCategoryMatches.length > 0) {
          const filtered = applyPriceBounds(
            exactCategoryMatches,
            request.priceBounds,
          );
          const products = request.postSort
            ? sortProductCards(filtered, request.postSort)
            : filtered;

          return buildRequestExecution(
            request,
            products,
            exactCategoryMatches.length,
            `category: ${request.categorySlug}`,
            request.postSort,
            request.priceBounds,
            exactCategoryMatches.length,
          );
        }

        const humanizedCategory = request.categorySlug.replace(/-/g, ' ');
        const semanticExecution = await executeSemanticRequest(
          request,
          humanizedCategory,
          semanticSearch,
          `semantic search: ${humanizedCategory}`,
        );

        if (semanticExecution.total > 0) {
          return semanticExecution;
        }
      }

      const collection = await catalog.getProductsByCategory(
        request.categorySlug,
        request.query,
      );

      // E4-T4 (finding H11): a category slug can be syntactically valid (it
      // may even be grounded against the real slug list from E4-T3) and
      // still return nothing -- e.g. a temporarily empty category, or a turn
      // where the slug list wasn't available. Retry once as a free-text
      // search on the same term rather than showing the user a dead end.
      if (collection.total === 0 && collection.products.length === 0) {
        const fallbackQuery = request.categorySlug.replace(/-/g, ' ');
        const fallbackCollection = await catalog.searchProducts(
          fallbackQuery,
          request.query,
        );
        const filtered = applyPriceBounds(
          fallbackCollection.products,
          request.priceBounds,
        );
        const products = request.postSort
          ? sortProductCards(filtered, request.postSort)
          : filtered;

        return buildRequestExecution(
          request,
          products,
          fallbackCollection.total,
          `search "${fallbackQuery}" (category "${request.categorySlug}" had no results)`,
          request.postSort,
          request.priceBounds,
          fallbackCollection.products.length,
        );
      }

      const filtered = applyPriceBounds(
        collection.products,
        request.priceBounds,
      );
      const products = request.postSort
        ? sortProductCards(filtered, request.postSort)
        : filtered;

      return buildRequestExecution(
        request,
        products,
        collection.total,
        `category: ${request.categorySlug}`,
        request.postSort,
        request.priceBounds,
        collection.products.length,
      );
    }
    case 'getProductById': {
      // An exact id lookup -- semantic ranking doesn't apply.
      const product = await catalog.getProductById(request.productId);
      const card = toProductCard(product);

      return buildRequestExecution(
        request,
        [card],
        1,
        `product: ${card.title}`,
      );
    }
    default:
      throw new Error('Unsupported product operation');
  }
}

async function executeSemanticRequest(
  request: ProductRetrievalSearchRequest | ProductRetrievalCategoryRequest,
  queryText: string,
  semanticSearch: SemanticSearchDependencies,
  source: string,
): Promise<ProductCopilotRequestExecution> {
  const matches = await rankBySemanticSimilarity(queryText, semanticSearch);
  const filtered = applyPriceBounds(
    matches.map((match) => match.product),
    request.priceBounds,
  );
  const products = request.postSort
    ? sortProductCards(filtered, request.postSort)
    : filtered;

  return buildRequestExecution(
    request,
    products,
    matches.length,
    source,
    request.postSort,
    request.priceBounds,
    matches.length,
  );
}

function buildRequestExecution(
  request: ProductRetrievalRequest,
  products: ProductCard[],
  total: number,
  source: string,
  postSort?: ProductRetrievalSortPlan | undefined,
  priceBounds?: ProductRetrievalPriceBounds | undefined,
  preFilterCount?: number,
): ProductCopilotRequestExecution {
  return {
    kind: 'request',
    plan: {
      kind: 'request',
      request: attachPostSort(request, postSort),
    },
    products,
    total,
    assistantGuidance: buildRequestGuidance(
      source,
      products.length,
      total,
      priceBounds,
      preFilterCount,
    ),
  };
}

function attachPostSort(
  request: ProductRetrievalRequest,
  postSort?: ProductRetrievalSortPlan | undefined,
): ProductRetrievalRequest {
  if (!postSort) {
    return request;
  }

  if (request.operation === 'searchProducts') {
    return {
      ...request,
      postSort,
    };
  }

  if (request.operation === 'getProductsByCategory') {
    return {
      ...request,
      postSort,
    };
  }

  return request;
}

function buildRequestGuidance(
  source: string,
  displayedCount: number,
  total: number,
  priceBounds?: ProductRetrievalPriceBounds | undefined,
  preFilterCount?: number,
): string {
  const priceFilterActive =
    priceBounds !== undefined && preFilterCount !== undefined;

  if (priceFilterActive && displayedCount === 0 && preFilterCount > 0) {
    return `${preFilterCount} product${preFilterCount === 1 ? '' : 's'} matched ${source}, but none were within the requested price range${describePriceBounds(priceBounds)}. Tell the user nothing matched that budget.`;
  }

  if (displayedCount === 0) {
    return `No products were returned for ${source}.`;
  }

  if (priceFilterActive && displayedCount < preFilterCount) {
    return `Show the ${displayedCount} of ${preFilterCount} product${preFilterCount === 1 ? '' : 's'} for ${source} within the requested price range${describePriceBounds(priceBounds)}.`;
  }

  if (displayedCount >= total) {
    return `Show the ${displayedCount} returned product card${displayedCount === 1 ? '' : 's'} for ${source}.`;
  }

  return `Show the top ${displayedCount} of ${total} products for ${source}.`;
}

function describePriceBounds(bounds: ProductRetrievalPriceBounds): string {
  if (bounds.priceMin !== undefined && bounds.priceMax !== undefined) {
    return ` ($${bounds.priceMin}-$${bounds.priceMax})`;
  }

  if (bounds.priceMax !== undefined) {
    return ` (under $${bounds.priceMax})`;
  }

  if (bounds.priceMin !== undefined) {
    return ` (over $${bounds.priceMin})`;
  }

  return '';
}

function applyPriceBounds(
  products: ProductCard[],
  bounds?: ProductRetrievalPriceBounds | undefined,
): ProductCard[] {
  if (!bounds) {
    return products;
  }

  return products.filter(
    (product) =>
      (bounds.priceMin === undefined || product.price >= bounds.priceMin) &&
      (bounds.priceMax === undefined || product.price <= bounds.priceMax),
  );
}

function buildTotalExecution(
  groups: ProductWidgetGroup[],
): ProductCopilotTotalExecution {
  const result = computeConversationTotal(groups);

  return {
    kind: 'total',
    ...result,
    assistantGuidance: buildTotalGuidance(result),
  };
}

function buildClarifyExecution(
  plan: ProductRetrievalClarifyPlan,
): ProductCopilotClarifyExecution {
  return {
    kind: 'clarify',
    question: plan.question,
    missingInformation: plan.missingInformation,
    assistantGuidance: `Ask the user: ${plan.question}`,
  };
}

function buildCatalogUnavailableExecution(): ProductCopilotCatalogUnavailableExecution {
  return {
    kind: 'catalog-unavailable',
    assistantGuidance:
      'The product catalog could not be reached. Apologize to the user, say the catalog is temporarily unavailable, and suggest trying again shortly. Do not invent products or prices.',
  };
}

function buildOffCatalogExecution(
  plan: ProductRetrievalOffCatalogPlan,
): ProductCopilotOffCatalogExecution {
  return {
    kind: 'off-catalog',
    requestedThing: plan.requestedThing,
    reason: plan.reason,
    ...(plan.suggestion ? { suggestion: plan.suggestion } : {}),
    assistantGuidance: plan.suggestion
      ? `Explain that ${plan.requestedThing} is outside the catalog and suggest ${plan.suggestion}.`
      : `Explain that ${plan.requestedThing} is outside the catalog and offer a nearby product search instead.`,
  };
}

function sortProductCards(
  products: ProductCard[],
  sort: ProductRetrievalSortPlan,
): ProductCard[] {
  return [...products].sort((left, right) => {
    const direction = sort.order === 'asc' ? 1 : -1;

    switch (sort.sortBy) {
      case 'title':
        return (
          direction *
          left.title.localeCompare(right.title, undefined, {
            sensitivity: 'base',
          })
        );
      case 'price':
        return direction * compareNumbers(left.price, right.price);
      case 'rating':
        return (
          direction *
          compareNumbers(
            left.rating ?? Number.NEGATIVE_INFINITY,
            right.rating ?? Number.NEGATIVE_INFINITY,
          )
        );
      default:
        return 0;
    }
  });
}

function compareNumbers(left: number, right: number): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

function toProductCard(product: Product): ProductCard {
  return {
    id: product.id,
    title: product.title,
    description: product.description,
    category: product.category,
    price: product.price,
    thumbnail: product.thumbnail,
    brand: product.brand,
    rating: product.rating,
  };
}
