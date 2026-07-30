import { useMemo, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

import type { ProductCard, ProductWidgetGroup } from '@bzk/contracts';
import { Badge, Button } from '@bzk/ui';

import { ProductCardV2 } from './product-card.js';

type SortOption =
  'relevance' | 'price-asc' | 'price-desc' | 'rating-desc' | 'title-asc';

const SORT_OPTIONS: { value: SortOption; label: string }[] = [
  { value: 'relevance', label: 'Best match' },
  { value: 'price-asc', label: 'Price: Low to High' },
  { value: 'price-desc', label: 'Price: High to Low' },
  { value: 'rating-desc', label: 'Rating: High to Low' },
  { value: 'title-asc', label: 'Name: A to Z' },
];

/**
 * Redesign replacement for App.tsx's ProductResultsWidget -- moved out of a
 * chat-bubble widget into the dedicated product-stage panel (see
 * docs/design/frontend-redesign-spec.md SS3.2). A compound request (e.g.
 * "shoes and shirts") can produce more than one group, one per distinct
 * need -- every group's products are combined into a single grid (deduped
 * by id, since two needs can independently surface the same product) rather
 * than kept in separate labeled sections; nothing from any group is
 * dropped, only the presentation is unified. Sorting and category filtering
 * apply to that combined list and are purely a display-layer concern here --
 * no re-fetch, all products are already in hand.
 */
export function ProductStage({
  groups,
  isStreamingWidget,
  shortlistedIds,
  onToggleShortlist,
  emptyState,
}: {
  groups: ProductWidgetGroup[];
  isStreamingWidget: boolean;
  shortlistedIds: Set<number>;
  onToggleShortlist: (product: ProductCard) => void;
  emptyState: ReactNode;
  // Which strategy actually produced `groups` -- undefined when there are
  // no groups yet (nothing to label). Rendered as a badge so sending the
  // same question twice with the composer's toggle flipped lets you
  // visually compare keyword vs. semantic results turn over turn.
}) {
  const [sort, setSort] = useState<SortOption>('relevance');
  const [excludedCategories, setExcludedCategories] = useState<Set<string>>(
    () => new Set(),
  );

  const allProducts = useMemo(
    () => dedupeById(groups.flatMap((group) => group.products)),
    [groups],
  );
  const categories = useMemo(
    () =>
      Array.from(new Set(allProducts.map((product) => product.category))).sort(
        (left, right) => left.localeCompare(right),
      ),
    [allProducts],
  );
  const filteredProducts = useMemo(
    () =>
      allProducts.filter(
        (product) => !excludedCategories.has(product.category),
      ),
    [allProducts, excludedCategories],
  );
  const visibleProducts = useMemo(
    () => sortProducts(filteredProducts, sort),
    [filteredProducts, sort],
  );

  if (allProducts.length === 0) {
    if (isStreamingWidget) {
      return (
        <div className="flex h-full min-h-[24rem] flex-col items-center justify-center gap-3 text-muted-foreground">
          <Loader2 className="size-6 animate-spin" />
          <p className="text-sm font-medium">Searching the catalog...</p>
        </div>
      );
    }

    return <>{emptyState}</>;
  }

  function toggleCategory(category: string): void {
    setExcludedCategories((current) => {
      const next = new Set(current);

      if (next.has(category)) {
        next.delete(category);
      } else {
        next.add(category);
      }

      return next;
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">
            {visibleProducts.length} product
            {visibleProducts.length === 1 ? '' : 's'}
          </Badge>
        </div>

        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Sort
          <span className="sr-only">products</span>
          <select
            aria-label="Sort products"
            value={sort}
            onChange={(event) => setSort(event.target.value as SortOption)}
            className="rounded-md border border-input bg-background px-2 py-1.5 text-sm text-foreground shadow-sm"
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {categories.length > 1 ? (
        <div className="flex flex-wrap gap-2">
          {categories.map((category) => {
            const isActive = !excludedCategories.has(category);

            return (
              <Button
                key={category}
                type="button"
                size="sm"
                variant={isActive ? 'default' : 'outline'}
                aria-pressed={isActive}
                onClick={() => toggleCategory(category)}
              >
                {category}
              </Button>
            );
          })}
        </div>
      ) : null}

      {visibleProducts.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {visibleProducts.map((product) => (
            <ProductCardV2
              key={product.id}
              product={product}
              isShortlisted={shortlistedIds.has(product.id)}
              onToggleShortlist={onToggleShortlist}
            />
          ))}
        </div>
      ) : (
        <p className="rounded-2xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-sm text-muted-foreground">
          No products match the selected filters.
        </p>
      )}
    </div>
  );
}

function dedupeById(products: ProductCard[]): ProductCard[] {
  const seen = new Set<number>();
  const result: ProductCard[] = [];

  for (const product of products) {
    if (!seen.has(product.id)) {
      seen.add(product.id);
      result.push(product);
    }
  }

  return result;
}

function sortProducts(
  products: ProductCard[],
  sort: SortOption,
): ProductCard[] {
  if (sort === 'relevance') {
    return products;
  }

  const sorted = [...products];

  switch (sort) {
    case 'price-asc':
      sorted.sort((left, right) => left.price - right.price);
      break;
    case 'price-desc':
      sorted.sort((left, right) => right.price - left.price);
      break;
    case 'rating-desc':
      sorted.sort(
        (left, right) =>
          (right.rating ?? Number.NEGATIVE_INFINITY) -
          (left.rating ?? Number.NEGATIVE_INFINITY),
      );
      break;
    case 'title-asc':
      sorted.sort((left, right) =>
        left.title.localeCompare(right.title, undefined, {
          sensitivity: 'base',
        }),
      );
      break;
  }

  return sorted;
}
