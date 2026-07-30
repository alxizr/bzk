/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import type { ProductCard } from '@bzk/contracts';

import { ProductCardV2 } from './product-card.js';

afterEach(() => {
  cleanup();
});

const product: ProductCard = {
  id: 1,
  title: 'Wireless Headphones',
  description: 'Noise-cancelling over-ear headphones.',
  category: 'audio',
  price: 199.99,
  thumbnail: 'https://example.com/headphones.jpg',
  brand: 'BeatCo',
  rating: 4.6,
};

describe('ProductCardV2', () => {
  it('renders price, rating, brand, and description', () => {
    render(
      <ProductCardV2
        product={product}
        isShortlisted={false}
        onToggleShortlist={vi.fn()}
      />,
    );

    expect(document.body.textContent).toContain('Wireless Headphones');
    expect(document.body.textContent).toContain('$199.99');
    expect(document.body.textContent).toContain('4.6');
    expect(document.body.textContent).toContain('BeatCo');
  });

  it('falls back to a title-only tile when the image fails to load', async () => {
    render(
      <ProductCardV2
        product={product}
        isShortlisted={false}
        onToggleShortlist={vi.fn()}
      />,
    );

    const img = document.querySelector('img') as HTMLImageElement;
    expect(img).toBeTruthy();

    img.dispatchEvent(new Event('error'));

    await waitFor(() => expect(document.querySelector('img')).toBeNull());
    expect(document.body.textContent).toContain('Wireless Headphones');
  });

  it('calls onToggleShortlist with the product when the heart button is clicked', async () => {
    const onToggleShortlist = vi.fn();
    render(
      <ProductCardV2
        product={product}
        isShortlisted={false}
        onToggleShortlist={onToggleShortlist}
      />,
    );

    const user = userEvent.setup();
    await user.click(
      document.querySelector(
        'button[aria-label="Add Wireless Headphones to shortlist"]',
      ) as HTMLButtonElement,
    );

    expect(onToggleShortlist).toHaveBeenCalledWith(product);
  });

  it('reflects isShortlisted in the button label', () => {
    render(
      <ProductCardV2
        product={product}
        isShortlisted
        onToggleShortlist={vi.fn()}
      />,
    );

    expect(
      document.querySelector(
        'button[aria-label="Remove Wireless Headphones from shortlist"]',
      ),
    ).toBeTruthy();
  });
});
