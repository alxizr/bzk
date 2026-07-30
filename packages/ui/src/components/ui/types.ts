import type * as React from 'react';
import * as SheetPrimitive from '@radix-ui/react-dialog';

export type SheetSide = 'top' | 'bottom' | 'left' | 'right';

export type SheetContentProps = React.ComponentProps<
  typeof SheetPrimitive.Content
> & {
  side?: SheetSide;
};
