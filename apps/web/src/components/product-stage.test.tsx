/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';

import type { ProductCard, ProductWidgetGroup } from '@bzk/contracts';

import { ProductStage } from './product-stage.js';

afterEach(() => {
  cleanup();
});

function makeProduct(overrides: Partial<ProductCard> = {}): ProductCard {
  return {
    id: 1,
    title: 'Wireless Headphones',
    description: 'Noise-cancelling over-ear headphones.',
    category: 'audio',
    price: 199.99,
    thumbnail: 'https://example.com/headphones.jpg',
    brand: 'BeatCo',
    rating: 4.6,
    ...overrides,
  };
}

describe('ProductStage', () => {
  it('shows the loading state when streaming and no groups yet', () => {
    render(
      <ProductStage
        groups={[]}
        isStreamingWidget
        shortlistedIds={new Set()}
        onToggleShortlist={vi.fn()}
        emptyState={<p>empty</p>}
      />,
    );

    expect(document.body.textContent).toContain('Searching the catalog...');
    expect(document.body.textContent).not.toContain('empty');
  });

  it('shows the empty state when not streaming and no groups', () => {
    render(
      <ProductStage
        groups={[]}
        isStreamingWidget={false}
        shortlistedIds={new Set()}
        onToggleShortlist={vi.fn()}
        emptyState={<p>Start shopping</p>}
      />,
    );

    expect(document.body.textContent).toContain('Start shopping');
  });

  it('shows the empty state when every group came back with zero products', () => {
    render(
      <ProductStage
        groups={[
          { query: 'boots', products: [] },
          { query: 'rain coat', products: [] },
        ]}
        isStreamingWidget={false}
        shortlistedIds={new Set()}
        onToggleShortlist={vi.fn()}
        emptyState={<p>Start shopping</p>}
      />,
    );

    expect(document.body.textContent).toContain('Start shopping');
  });

  it('combines every group into one grid, not just one (compound-request regression guard)', () => {
    const shoe = makeProduct({
      id: 10,
      title: 'Green Shoe',
      category: 'shoes',
    });
    const shirt = makeProduct({
      id: 20,
      title: 'Red Shirt',
      category: 'shirts',
    });

    const groups: ProductWidgetGroup[] = [
      { query: 'shoes', products: [shoe] },
      { query: 'shirts', products: [shirt] },
    ];

    render(
      <ProductStage
        groups={groups}
        isStreamingWidget={false}
        shortlistedIds={new Set()}
        onToggleShortlist={vi.fn()}
        emptyState={<p>empty</p>}
      />,
    );

    expect(document.body.textContent).toContain('Green Shoe');
    expect(document.body.textContent).toContain('Red Shirt');
    expect(document.body.textContent).toContain('2 products');
  });

  it('deduplicates a product that appears in more than one group', () => {
    const shared = makeProduct({ id: 1, title: 'Wireless Headphones' });
    const groups: ProductWidgetGroup[] = [
      { query: 'headphones', products: [shared] },
      { query: 'audio gear', products: [shared] },
    ];

    render(
      <ProductStage
        groups={groups}
        isStreamingWidget={false}
        shortlistedIds={new Set()}
        onToggleShortlist={vi.fn()}
        emptyState={<p>empty</p>}
      />,
    );

    expect(document.body.textContent).toContain('1 product');
    expect(
      document.querySelectorAll('[aria-label*="Wireless Headphones"]'),
    ).toHaveLength(1);
  });

  it('marks shortlisted products via shortlistedIds', () => {
    const product = makeProduct();
    render(
      <ProductStage
        groups={[{ query: 'audio', products: [product] }]}
        isStreamingWidget={false}
        shortlistedIds={new Set([product.id])}
        onToggleShortlist={vi.fn()}
        emptyState={<p>empty</p>}
      />,
    );

    expect(
      document.querySelector(
        'button[aria-label="Remove Wireless Headphones from shortlist"]',
      ),
    ).toBeTruthy();
  });

  describe('dynamic sorting and filtering', () => {
    const cheapHat = makeProduct({
      id: 1,
      title: 'Basic Cap',
      category: 'hats',
      price: 12,
      rating: 3.1,
    });
    const midShirt = makeProduct({
      id: 2,
      title: 'Cotton Shirt',
      category: 'shirts',
      price: 45,
      rating: 4.9,
    });
    const pricyBoots = makeProduct({
      id: 3,
      title: 'Leather Boots',
      category: 'shoes',
      price: 210,
      rating: 4.2,
    });
    const groups: ProductWidgetGroup[] = [
      { query: 'accessories', products: [cheapHat, midShirt, pricyBoots] },
    ];

    function renderStage() {
      return render(
        <ProductStage
          groups={groups}
          isStreamingWidget={false}
          shortlistedIds={new Set()}
          onToggleShortlist={vi.fn()}
          emptyState={<p>empty</p>}
        />,
      );
    }

    function productOrder(): string[] {
      return Array.from(document.querySelectorAll('h3')).map(
        (el) => el.textContent ?? '',
      );
    }

    it('sorts by price ascending/descending', async () => {
      renderStage();
      const user = userEvent.setup();
      const sortSelect = screen.getByLabelText('Sort products');

      await user.selectOptions(sortSelect, 'price-asc');
      expect(productOrder()).toEqual([
        'Basic Cap',
        'Cotton Shirt',
        'Leather Boots',
      ]);

      await user.selectOptions(sortSelect, 'price-desc');
      expect(productOrder()).toEqual([
        'Leather Boots',
        'Cotton Shirt',
        'Basic Cap',
      ]);
    });

    it('sorts by rating descending', async () => {
      renderStage();
      const user = userEvent.setup();
      await user.selectOptions(
        screen.getByLabelText('Sort products'),
        'rating-desc',
      );

      expect(productOrder()).toEqual([
        'Cotton Shirt',
        'Leather Boots',
        'Basic Cap',
      ]);
    });

    it('filters out a deselected category', async () => {
      renderStage();
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'shoes' }));

      expect(document.body.textContent).not.toContain('Leather Boots');
      expect(document.body.textContent).toContain('Basic Cap');
      expect(document.body.textContent).toContain('Cotton Shirt');
      expect(document.body.textContent).toContain('2 products');
    });

    it('shows a no-match message when every category is filtered out', async () => {
      renderStage();
      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'hats' }));
      await user.click(screen.getByRole('button', { name: 'shirts' }));
      await user.click(screen.getByRole('button', { name: 'shoes' }));

      expect(document.body.textContent).toContain(
        'No products match the selected filters.',
      );
    });
  });
});
