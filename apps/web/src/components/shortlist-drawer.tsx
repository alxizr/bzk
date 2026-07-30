import { Trash2 } from 'lucide-react';

import type { ProductCard } from '@bzk/contracts';
import {
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@bzk/ui';

// Frontend redesign spec §3.4: presentational only -- takes items + a
// remove callback as props, does not know where they came from (the
// coordinator wires this to useShortlist() in App.tsx). Controlled via
// open/onOpenChange, matching the existing Sheet pattern used for the
// mobile conversations drawer in App.tsx.
export interface ShortlistDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: ProductCard[];
  onRemove: (productId: number) => void;
}

export function ShortlistDrawer({
  open,
  onOpenChange,
  items,
  onRemove,
}: ShortlistDrawerProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-[min(100vw,24rem)] flex-col gap-4 overflow-y-auto p-4 sm:max-w-sm"
      >
        <SheetHeader className="space-y-1 pr-12 text-left">
          <SheetTitle>Shortlist</SheetTitle>
          <SheetDescription>
            Products you have saved for later. This is not a cart -- there is no
            checkout in this catalog.
          </SheetDescription>
        </SheetHeader>

        {items.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
            Nothing saved yet.
          </div>
        ) : (
          <ul className="flex-1 space-y-3 overflow-y-auto">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 rounded-lg border border-border p-3"
              >
                <img
                  src={item.thumbnail}
                  alt={item.title}
                  className="size-14 shrink-0 rounded-md object-cover"
                  loading="lazy"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.title}</p>
                  <p className="text-xs text-muted-foreground">
                    ${item.price.toFixed(2)}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => onRemove(item.id)}
                  aria-label={`Remove ${item.title} from shortlist`}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
