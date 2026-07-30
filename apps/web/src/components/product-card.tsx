import { useState } from 'react';
import { Heart } from 'lucide-react';

import type { ProductCard } from '@bzk/contracts';
import { Badge } from '@bzk/ui';

/**
 * Redesign replacement for App.tsx's ProductCardView. Bigger "hero" image
 * area, price/rating promoted to the most visually prominent elements (not
 * small muted text), brand as a badge, and a shortlist toggle. Shortlisted
 * state and the toggle handler are owned by the caller (a `useShortlist`
 * hook elsewhere) -- this component only renders what it's given.
 */
export function ProductCardV2({
  product,
  isShortlisted,
  onToggleShortlist,
}: {
  product: ProductCard;
  isShortlisted: boolean;
  onToggleShortlist: (product: ProductCard) => void;
}) {
  const [imageError, setImageError] = useState(false);

  return (
    <article className="group relative overflow-hidden rounded-2xl border border-border bg-background shadow-sm transition-shadow hover:shadow-md">
      <button
        type="button"
        aria-pressed={isShortlisted}
        aria-label={
          isShortlisted
            ? `Remove ${product.title} from shortlist`
            : `Add ${product.title} to shortlist`
        }
        onClick={() => onToggleShortlist(product)}
        className="absolute right-3 top-3 z-10 flex size-9 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm backdrop-blur transition-colors hover:bg-background"
      >
        <Heart
          className={
            isShortlisted
              ? 'size-4 fill-primary text-primary'
              : 'size-4 text-muted-foreground'
          }
        />
      </button>

      <div className="aspect-[4/5] overflow-hidden bg-muted/40">
        {imageError ? (
          <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-muted via-muted/70 to-muted/40 px-4 text-center text-sm font-medium text-muted-foreground">
            <span className="line-clamp-2">{product.title}</span>
          </div>
        ) : (
          <img
            src={product.thumbnail}
            alt={product.title}
            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
            loading="lazy"
            onError={() => setImageError(true)}
          />
        )}
      </div>

      <div className="space-y-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="line-clamp-2 text-sm font-medium leading-snug text-foreground">
            {product.title}
          </h3>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-lg font-semibold tracking-tight text-foreground">
            ${product.price.toFixed(2)}
          </span>
          {typeof product.rating === 'number' ? (
            <span className="flex items-center gap-1 text-sm font-medium text-muted-foreground">
              ★ {product.rating.toFixed(1)}
            </span>
          ) : null}
        </div>

        <p className="line-clamp-2 text-sm text-muted-foreground">
          {product.description}
        </p>

        <div className="flex flex-wrap gap-2 pt-1 text-xs text-muted-foreground">
          <Badge variant="secondary">{product.category}</Badge>
          {product.brand ? (
            <Badge variant="outline">{product.brand}</Badge>
          ) : null}
        </div>
      </div>
    </article>
  );
}
