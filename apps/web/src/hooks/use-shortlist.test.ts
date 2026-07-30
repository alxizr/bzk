/** @vitest-environment jsdom */

import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProductCard } from '@bzk/contracts';

import { useShortlist } from './use-shortlist.js';

const productA: ProductCard = {
  id: 1,
  title: 'Blue Shirt',
  description: 'A shirt',
  category: 'mens-shirts',
  price: 29.99,
  thumbnail: 'shirt.png',
  brand: 'BrandCo',
  rating: 4.2,
};

const productB: ProductCard = {
  id: 2,
  title: 'Red Shoes',
  description: 'Shoes',
  category: 'womens-shoes',
  price: 49.99,
  thumbnail: 'shoes.png',
  brand: null,
  rating: null,
};

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe('useShortlist', () => {
  it('starts empty when nothing is stored', () => {
    const { result } = renderHook(() => useShortlist());

    expect(result.current.items).toEqual([]);
  });

  it('toggle adds then removes a product', () => {
    const { result } = renderHook(() => useShortlist());

    act(() => {
      result.current.toggle(productA);
    });
    expect(result.current.items).toEqual([productA]);
    expect(result.current.isShortlisted(productA.id)).toBe(true);

    act(() => {
      result.current.toggle(productA);
    });
    expect(result.current.items).toEqual([]);
    expect(result.current.isShortlisted(productA.id)).toBe(false);
  });

  it('remove drops an item by id even if it was added earlier', () => {
    const { result } = renderHook(() => useShortlist());

    act(() => {
      result.current.toggle(productA);
      result.current.toggle(productB);
    });
    expect(result.current.items).toHaveLength(2);

    act(() => {
      result.current.remove(productA.id);
    });
    expect(result.current.items).toEqual([productB]);
  });

  it('persists to localStorage and a fresh hook instance reads it back', () => {
    const { result, unmount } = renderHook(() => useShortlist());

    act(() => {
      result.current.toggle(productA);
    });
    unmount();

    const { result: nextResult } = renderHook(() => useShortlist());
    expect(nextResult.current.items).toEqual([productA]);
  });

  it('degrades to an empty list when the stored value is corrupted', () => {
    window.localStorage.setItem('bzk-shortlist', '{{{');

    const { result } = renderHook(() => useShortlist());

    expect(result.current.items).toEqual([]);
  });

  it('degrades to an empty list when the stored value is not an array', () => {
    window.localStorage.setItem(
      'bzk-shortlist',
      JSON.stringify({ not: 'an array' }),
    );

    const { result } = renderHook(() => useShortlist());

    expect(result.current.items).toEqual([]);
  });

  it('does not throw when setItem fails (e.g. QuotaExceededError)', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError');
    });

    const { result } = renderHook(() => useShortlist());

    expect(() => {
      act(() => {
        result.current.toggle(productA);
      });
    }).not.toThrow();

    // The in-memory list still updates for the rest of this session even
    // though persistence failed.
    expect(result.current.items).toEqual([productA]);
  });
});
