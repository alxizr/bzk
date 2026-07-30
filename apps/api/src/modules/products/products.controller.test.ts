import { describe, expect, it, vi } from 'vitest';

import type { ProductCategory } from '@bzk/contracts';

import { ProductsController } from './products.controller.js';
import type { ProductsService } from './products.service.js';

describe('ProductsController', () => {
  it('wraps the real category list in the ProductCategoriesResponse shape', async () => {
    const categories: ProductCategory[] = [
      {
        slug: 'mens-shirts',
        name: 'Mens Shirts',
        url: 'https://dummyjson.com/products/category/mens-shirts',
      },
      {
        slug: 'laptops',
        name: 'Laptops',
        url: 'https://dummyjson.com/products/category/laptops',
      },
    ];
    const productsService = {
      getCategories: vi.fn().mockResolvedValue(categories),
    } as unknown as ProductsService;

    const controller = new ProductsController(productsService);

    await expect(controller.getCategories()).resolves.toEqual({ categories });
    expect(productsService.getCategories).toHaveBeenCalledTimes(1);
  });
});
