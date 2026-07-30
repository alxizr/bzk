import { useCallback, useEffect, useState } from 'react';

import type { ProductCard } from '@bzk/contracts';

import { readStoredValue, writeStoredValue } from '../lib/storage.js';

// Frontend redesign spec §3.4/§5: a lightweight "save for later" list, not a
// cart -- this catalog has no checkout flow, and none is added here. Storage
// access goes through lib/storage.ts (E9-T4), so an unavailable or full
// store degrades to an in-memory-only list instead of crashing.
const SHORTLIST_STORAGE_KEY = 'bzk-shortlist';

export interface UseShortlistResult {
  items: ProductCard[];
  toggle: (product: ProductCard) => void;
  remove: (productId: number) => void;
  isShortlisted: (productId: number) => boolean;
}

export function useShortlist(): UseShortlistResult {
  const [items, setItems] = useState<ProductCard[]>(() => readShortlist());

  useEffect(() => {
    writeShortlist(items);
  }, [items]);

  const toggle = useCallback((product: ProductCard) => {
    setItems((current) => {
      const alreadyShortlisted = current.some((item) => item.id === product.id);

      return alreadyShortlisted
        ? current.filter((item) => item.id !== product.id)
        : [...current, product];
    });
  }, []);

  const remove = useCallback((productId: number) => {
    setItems((current) => current.filter((item) => item.id !== productId));
  }, []);

  const isShortlisted = useCallback(
    (productId: number) => items.some((item) => item.id === productId),
    [items],
  );

  return { items, toggle, remove, isShortlisted };
}

function readShortlist(): ProductCard[] {
  const raw = readStoredValue(SHORTLIST_STORAGE_KEY);

  if (!raw) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ProductCard[]) : [];
  } catch {
    // Corrupted stored value -- start from an empty list rather than
    // crashing on boot. Storage *availability* is already handled by the
    // wrapper; only shape validation belongs here.
    return [];
  }
}

function writeShortlist(items: ProductCard[]): void {
  writeStoredValue(SHORTLIST_STORAGE_KEY, JSON.stringify(items));
}
