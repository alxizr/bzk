import { Button } from '@bzk/ui';

const GENERIC_PROMPTS = ['Something under $50', 'Surprise me'];
const MAX_CATEGORY_PROMPTS = 6;

/**
 * Shown in ProductStage's emptyState slot when there's nothing to display
 * yet (docs/design/frontend-redesign-spec.md §3.5) -- a guided starting
 * point instead of a blank panel. Category chips are built from the real,
 * grounded DummyJSON category list (see apps/api/src/modules/products'
 * /products/categories endpoint) so they always name something the
 * catalog actually carries, never a hardcoded or guessed list.
 */
export function StarterPrompts({
  categorySlugs,
  onPromptSelect,
}: {
  categorySlugs: string[];
  onPromptSelect: (prompt: string) => void;
}) {
  const categoryPrompts = categorySlugs
    .slice(0, MAX_CATEGORY_PROMPTS)
    .map((slug) => `Show me ${humanizeCategorySlug(slug)}`);
  const prompts = [...categoryPrompts, ...GENERIC_PROMPTS];

  return (
    <div className="flex h-full min-h-[24rem] flex-col items-center justify-center gap-6 px-6 text-center">
      <div className="space-y-2">
        <h2 className="text-3xl font-semibold tracking-tight">
          What are you shopping for?
        </h2>
        <p className="text-sm text-muted-foreground">
          Ask for a product, a category, or a budget and I&apos;ll search the
          catalog.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2">
        {prompts.map((prompt) => (
          <Button
            key={prompt}
            type="button"
            variant="outline"
            size="sm"
            className="rounded-full"
            onClick={() => onPromptSelect(prompt)}
          >
            {prompt}
          </Button>
        ))}
      </div>
    </div>
  );
}

function humanizeCategorySlug(slug: string): string {
  return slug.replace(/-/g, ' ');
}
