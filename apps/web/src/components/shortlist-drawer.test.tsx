/** @vitest-environment jsdom */

import { cleanup, render, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProductCard } from '@bzk/contracts';

import { ShortlistDrawer } from './shortlist-drawer.js';

const product: ProductCard = {
  id: 1,
  title: 'Blue Shirt',
  description: 'A shirt',
  category: 'mens-shirts',
  price: 29.99,
  thumbnail: 'shirt.png',
  brand: 'BrandCo',
  rating: 4.2,
};

afterEach(() => {
  cleanup();
});

describe('ShortlistDrawer', () => {
  it('shows an empty-state message when there are no items', () => {
    render(
      <ShortlistDrawer
        open
        onOpenChange={() => {}}
        items={[]}
        onRemove={() => {}}
      />,
    );

    expect(document.body.textContent).toContain('Nothing saved yet.');
  });

  it('renders each item and calls onRemove with the right id', async () => {
    const onRemove = vi.fn();
    render(
      <ShortlistDrawer
        open
        onOpenChange={() => {}}
        items={[product]}
        onRemove={onRemove}
      />,
    );

    expect(document.body.textContent).toContain('Blue Shirt');
    expect(document.body.textContent).toContain('$29.99');

    const user = userEvent.setup();
    const removeButton = document.querySelector(
      `button[aria-label="Remove ${product.title} from shortlist"]`,
    ) as HTMLButtonElement;
    expect(removeButton).toBeTruthy();

    await user.click(removeButton);

    await waitFor(() => expect(onRemove).toHaveBeenCalledWith(product.id));
  });

  it('does not render its content when closed', () => {
    render(
      <ShortlistDrawer
        open={false}
        onOpenChange={() => {}}
        items={[product]}
        onRemove={() => {}}
      />,
    );

    expect(document.body.textContent).not.toContain('Blue Shirt');
  });
});
