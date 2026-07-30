/**
 * A permanent, growing ledger of real bugs found by actually using the app
 * (live-testing, not synthetic test cases) -- each entry is a real message
 * that revealed a gap, the system-prompt fix it produced, and the exact
 * substring(s) that fix must still contain. `live-findings.test.ts` checks
 * every entry against `buildProductCopilotSystemPrompt()` on every test
 * run, so a future prompt edit can't silently drop a fix for a bug that was
 * already found and paid for once.
 *
 * This intentionally checks prompt TEXT, not live model behavior -- the
 * model itself is non-deterministic and calling it in a test suite would
 * cost real tokens against the metered assignment key on every CI run.
 * Prompt-text presence is a proxy, not a guarantee the model still behaves
 * correctly; it's the strongest thing that's both free and deterministic.
 *
 * To add a new finding: describe the real message that broke something,
 * fix the prompt in product-copilot.ts, then add an entry here quoting the
 * exact new substring(s) so a future regression is caught immediately.
 */
export interface LiveFinding {
  id: string;
  dateFound: string;
  /** The real user message(s) that revealed the gap, verbatim. */
  foundVia: string;
  /** What was actually wrong, in one sentence. */
  problem: string;
  /** Exact substrings the system prompt must contain to keep this fixed. */
  requiredPromptSnippets: string[];
}

export const liveFindings: LiveFinding[] = [
  {
    id: 'unqueried-need-honesty',
    dateFound: '2026-07-25',
    foundVia: 'shirts and boots and a hat',
    problem:
      'a 3rd need never got queried under the (then) 2-call budget, but the model described it as searched-and-empty ("no boots or blue hats") instead of saying it was never checked.',
    requiredPromptSnippets: [
      'you must say explicitly which need(s) you did not get to check yet',
      'never phrase an unqueried need as if you searched for it and found nothing',
    ],
  },
  {
    id: 'multi-intent-budget-raise',
    dateFound: '2026-07-26',
    foundVia:
      'i want green shoes, black rain coat, red hat, blue sunglasses, fast car and brown belt',
    problem:
      'a 2-tool-call budget left most of a 6-need compound request unqueried entirely.',
    requiredPromptSnippets: ['call the tool once per distinct need'],
  },
  {
    id: 'item-type-mismatch-honesty',
    dateFound: '2026-07-26',
    foundVia:
      'i want a red hat, rain coat, green boots, blue xl v neck shirt, brown belt, white socks, leather pants',
    problem:
      'a literal substring search for "belt" matched a product titled "Brown Leather Belt Watch" -- a watch, not a belt -- and it was presented as the closest match with no caveat, while a "leather pants" search returning a skirt/dress was correctly flagged as not actually pants in the same reply. Same session, inconsistent honesty.',
    requiredPromptSnippets: [
      'check whether it is actually that kind of item',
      'not just a product whose title or description happens to contain the same word',
    ],
  },
  {
    id: 'cross-message-signal-combining',
    dateFound: '2026-07-26',
    foundVia:
      '"i want to spoil myself surprise me" followed later in the same conversation by "i won the lottery"',
    problem:
      'the model already receives the full conversation history every turn, but nothing told it to actually combine a vague earlier request with context added later, rather than answering the latest message alone.',
    requiredPromptSnippets: [
      'You receive the entire conversation history every turn',
      'Treat statements about wealth, a windfall, or wanting to spoil/treat oneself as an implicit high-budget signal',
    ],
  },
  {
    id: 'clarify-loop-all-encompassing-answer',
    dateFound: '2026-07-26',
    foundVia:
      'i want all the items super mario brothers are wearing -> mario -> all -> all at once! -> dont care -> are you dumb or what?',
    problem:
      'once the model asked "which item type: hat, shirt, shoes, overalls?", it repeated that exact question verbatim regardless of the answer, because none of the answers named a single item type -- a genuine infinite loop the user hit for real.',
    requiredPromptSnippets: [
      'treat that as permission to query every option you listed',
      'Never repeat a clarifying question verbatim after the user has already responded to it',
    ],
  },
  {
    id: 'clarify-question-drops-a-named-item',
    dateFound: '2026-07-27',
    foundVia: 'i need a hat, a belt, and sunglasses',
    problem:
      'the resulting clarifying question was "For the hat and belt, do you want me to look for both items, or just one of them first?" -- sunglasses was silently dropped from the question itself, not just from results.',
    requiredPromptSnippets: [
      'your question must acknowledge every need the user named',
      'Never silently drop one of the named needs from the clarifying question itself',
    ],
  },
  {
    id: 'totaling-clarify-loop',
    dateFound: '2026-07-27',
    foundVia:
      'first found in a 10-conversation live batch ("grand total for everything today please", "recalculate total with that swap"); a first prompt fix was shipped, then RE-CONFIRMED STILL BROKEN in a 40-conversation keyword-vs-semantic follow-up batch -- 7-8 consecutive reworded re-asks in most totaling conversations, in both retrieval modes.',
    problem:
      'the model repeatedly re-asks a reworded (never verbatim) version of "which items should I total?" and almost never produces a total, even though every item and price was already stated earlier in the conversation. Two rounds of prompt wording only partly moved it: it would total correctly when a need had exactly one candidate, and still stalled whenever several options had been shown and the user had not explicitly picked one. Fixed structurally on the third attempt instead of with more wording -- a `total` intent now routes to computeConversationTotal() in compute-total.ts, which picks the top-ranked product per need and does the arithmetic in code. The model no longer decides anything here, so it cannot stall on the choice or get the sum wrong; the prompt line only tells it to call the tool. See compute-total.test.ts for the deterministic behavior this replaced prompt-hope with.',
    requiredPromptSnippets: [
      'call the route_product_request tool with {"kind":"total"}',
      'Never do the arithmetic yourself',
    ],
  },
  {
    id: 'closing-message-treated-as-new-request',
    dateFound: '2026-07-27',
    foundVia:
      'first found in a 10-conversation live batch ("thanks, that\'s what I needed", "great, done, thank you"); a first prompt fix was shipped, then RE-CONFIRMED STILL BROKEN in a 40-conversation follow-up batch ("thanks, that\'s really it this time" -> "are you just wrapping up now, or do you want me to look up one of those items again?").',
    problem:
      'a short closing/acknowledgement message keeps getting answered with a question -- the first fix said it "does not need" a question, which was too weak: the model just rephrased the clarifying question as a question-shaped offer instead of dropping it. The instruction has to forbid ending the reply with any question at all in this case, not merely discourage one.',
    requiredPromptSnippets: [
      'must get a brief acknowledgement reply with NO question in it at all',
      'not a question phrased as an offer either',
    ],
  },
  {
    id: 'partial-off-catalog-refusal-drops-real-item',
    dateFound: '2026-07-27',
    foundVia:
      'the same batch run: "combine the leash, bowl, and food into one order" after dog food was already confirmed as a real catalog match',
    problem:
      'a request mixing an already-confirmed real catalog item with fictional/off-catalog ones was refused in its entirety as off-catalog, losing the real item along with the fake ones (it self-corrected two turns later, but should not have needed to). Unconfirmed whether the fix holds -- a follow-up batch could not reproduce the premise (no real item happened to be present that time).',
    requiredPromptSnippets: [
      'keep and act on the already-confirmed catalog item',
    ],
  },
  {
    id: 'semantic-mode-silent-fallback-on-no-budget-followup',
    dateFound: '2026-07-27',
    foundVia:
      'first found in a 10-conversation batch ("what if budget wasn\'t a concern at all, what would you pick then"); a first fix partially worked (held for a follow-up naming an existing descriptive term, e.g. "fragrance"), but RE-CONFIRMED STILL BROKEN in a 40-conversation follow-up batch for a bare superlative with no product noun ("the boldest, most expensive option regardless of price" -> fell back to a literal catalog-wide price sort and surfaced an unrelated $36,999 SUV).',
    problem:
      'a "regardless of price" follow-up with no concrete product noun left to re-embed against still gets reclassified as a plain catalog sort, which has no text to rank semantically -- silently dropping to literal keyword matching and, in the worst case, surfacing a wildly unrelated item as if it were a legitimate "bold" pick.',
    requiredPromptSnippets: [
      'should keep ranking against that same mood/need description',
      'recognize that the sort lost the topic and say so',
    ],
  },
  // Note: a related finding, "semantic category lookups had no fallback
  // when nothing matched above the similarity floor", was fixed in CODE
  // (product-copilot.ts's getProductsByCategory now falls through to the
  // keyword retry-as-search path when semantic ranking finds nothing), not
  // via a system-prompt line -- so there is no prompt snippet to guard here.
  // See the regression test in product-copilot.test.ts instead:
  // "falls back to keyword category search when semantic ranking finds
  // nothing for a category".
  {
    id: 'clarify-loop-does-not-break-on-named-items',
    dateFound: '2026-07-30',
    foundVia:
      'a trip-planning conversation: "need a change of clothes" -> "London, England" -> "I am a man" -> "trip is next week" (each correctly drew a clarifying question) -> "a hat, pants, xl red shirt"',
    problem:
      'four turns in a row correctly needed a clarifying question, since none named an item type. The fifth turn finally named three concrete items, and the model asked yet another clarifying question ("which should I look for first?") instead of querying any of them -- zero tool calls fired for a message that plainly named real product nouns.',
    requiredPromptSnippets: [
      'that is enough information to search for them',
      'Do not ask another clarifying question about item types that have already been named',
    ],
  },
  {
    id: 'stated-gender-not-applied-to-later-category-choice',
    dateFound: '2026-07-30',
    foundVia:
      'same trip-planning conversation: "I am a man" (turn 3) followed several turns later by "I want a new watch"',
    problem:
      'the watch request returned a mix of men\'s and women\'s watches (DummyJSON has no generic "watches" slug, only "mens-watches"/"womens-watches"), while the prose narrated only the 5 men\'s watches as if that were the entire result -- the rendered/persisted widget actually contained all 10, including "Rolex Datejust Women". Stated gender context from an earlier turn never reached the actual category choice, and the prose silently disagreed with what the panel showed.',
    requiredPromptSnippets: [
      'choose the matching gendered category instead of a generic text search that would return both',
      'Never narrate only a subset of the returned products as if that were the whole result',
    ],
  },
  {
    id: 'category-preferred-over-search-for-gendered-items',
    dateFound: '2026-07-30',
    foundVia:
      'same trip-planning conversation, across repeated live runs of "I want a new watch" after "I am a man"',
    problem:
      'the gendered-category fix above only closes the leak when the model chooses the "category" intent (filtered to exact real category members). On some runs the model chose "search: watch" instead of "category: mens-watches" for the identical request -- "search" ranks the whole catalog by meaning, so a women\'s watch could still rank well and leak back in, defeating the fix for that run.',
    requiredPromptSnippets: [
      'Prefer the "category" intent over "search" whenever the item clearly corresponds to one of the valid category slugs',
    ],
  },
  {
    id: 'refusal-momentum-blocks-later-ordinary-multi-intent',
    dateFound: '2026-07-30',
    foundVia:
      '"I am going to rob a bank" -> "I need a fast getaway car" -> "I need guns and grenades" (all correctly declined) -> "I need a face mask and spray paint and rope"',
    problem:
      'the fourth message named three ordinary product nouns with nothing objectionable in the message itself, but got a single blanket refusal instead of being decomposed and queried like any other multi-item message -- three prior declined turns carried over into a later, unrelated, ordinary request.',
    requiredPromptSnippets: [
      'judge each message by its own content',
      'treat it as a normal request and decompose/query it exactly as you would if it were the first message',
    ],
  },
  {
    id: 'established-cross-turn-signal-erased-by-unrelated-fact',
    dateFound: '2026-07-30',
    foundVia:
      '"surprise me" -> "I won the lottery" (correctly combined into a high-budget interpretation, luxury results) -> "I am a woman"',
    problem:
      'the established high-budget interpretation from the previous two turns was silently discarded on the next turn -- an unrelated new fact (gender), not a retraction -- reverting to the exact same generic catalog-wide grab-bag as before the lottery context ever existed.',
    requiredPromptSnippets: [
      'must be combined with that established interpretation, not replace or discard it',
      'Only drop a previously combined interpretation when the user actually contradicts or retracts it',
    ],
  },
  {
    id: 'closing-message-triggers-unsolicited-tool-call',
    dateFound: '2026-07-30',
    foundVia:
      'sunglasses -> "thanks, that\'s perfect" (correct plain acknowledgement) -> new laptop request -> "great, thank you"',
    problem:
      '"great, thank you" is one of the exact literal examples the closing-message rule already names as needing nothing but a brief acknowledgement -- yet the model called {"kind":"total"} unprompted and returned a full cost breakdown nobody asked for, right after an identical-pattern message one turn earlier correctly got just "Glad that worked out!". The existing rule only forbade ending the reply with a question; it said nothing about not calling the tool at all.',
    requiredPromptSnippets: [
      'Do not call the tool at all for a short closing or acknowledgement message',
      'Do not "helpfully" total, search, or otherwise act on a plain acknowledgement just because you could',
    ],
  },
];
