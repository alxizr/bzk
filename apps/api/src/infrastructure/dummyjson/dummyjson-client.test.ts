import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDummyJsonClient } from './index.js';

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'content-type': 'application/json',
    },
  });
}

describe('createDummyJsonClient', () => {
  it('builds search URLs and maps product collections', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));

      expect(url.toString()).toBe(
        'https://dummyjson.test/products/search?q=wireless+headphones&limit=2&skip=4&sortBy=price&order=desc&select=id%2Ctitle%2Cprice%2Cthumbnail',
      );

      return jsonResponse({
        products: [
          {
            id: 1,
            title: 'Wireless Headphones',
            description: 'Balanced sound with noise cancellation.',
            category: 'electronics',
            price: 99,
            brand: 'Acme',
            rating: 4.7,
            thumbnail: 'https://cdn.example/headphones.png',
          },
        ],
        total: 1,
        skip: 4,
        limit: 2,
      });
    });

    const client = createDummyJsonClient({
      baseUrl: 'https://dummyjson.test',
      fetch: fetchMock,
    });

    await expect(
      client.searchProducts('wireless headphones', {
        limit: 2,
        skip: 4,
        sortBy: 'price',
        order: 'desc',
        select: ['id', 'title', 'price', 'thumbnail'],
      }),
    ).resolves.toEqual({
      products: [
        {
          id: 1,
          title: 'Wireless Headphones',
          description: 'Balanced sound with noise cancellation.',
          category: 'electronics',
          price: 99,
          thumbnail: 'https://cdn.example/headphones.png',
          brand: 'Acme',
          rating: 4.7,
        },
      ],
      total: 1,
      skip: 4,
      limit: 2,
    });
  });

  it('fetches categories and product details from the typed endpoints', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          id: 9,
          title: 'Smart Watch',
          description: 'Tracks fitness and notifications.',
          category: 'smartphones',
          price: 179,
          discountPercentage: 12.5,
          rating: 4.4,
          stock: 10,
          brand: 'Nova',
          sku: 'NW-9',
          weight: 0.2,
          dimensions: { width: 3, height: 1, depth: 0.5 },
          warrantyInformation: '1 year warranty',
          shippingInformation: 'Ships within 2 days',
          availabilityStatus: 'In Stock',
          tags: ['wearables', 'fitness'],
          images: ['https://cdn.example/watch.png'],
          thumbnail: 'https://cdn.example/watch-thumb.png',
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse([
          {
            slug: 'smartphones',
            name: 'Smartphones',
            url: '/products/category/smartphones',
          },
        ]),
      )
      .mockResolvedValueOnce(jsonResponse(['smartphones', 'laptops']));

    const client = createDummyJsonClient({
      baseUrl: 'https://dummyjson.test',
      fetch: fetchMock,
    });

    await expect(client.getProductById(9)).resolves.toEqual({
      id: 9,
      title: 'Smart Watch',
      description: 'Tracks fitness and notifications.',
      category: 'smartphones',
      price: 179,
      discountPercentage: 12.5,
      rating: 4.4,
      stock: 10,
      brand: 'Nova',
      sku: 'NW-9',
      weight: 0.2,
      dimensions: { width: 3, height: 1, depth: 0.5 },
      warrantyInformation: '1 year warranty',
      shippingInformation: 'Ships within 2 days',
      availabilityStatus: 'In Stock',
      tags: ['wearables', 'fitness'],
      images: ['https://cdn.example/watch.png'],
      thumbnail: 'https://cdn.example/watch-thumb.png',
    });

    await expect(client.getCategories()).resolves.toEqual([
      {
        slug: 'smartphones',
        name: 'Smartphones',
        url: '/products/category/smartphones',
      },
    ]);

    await expect(client.getCategoryList()).resolves.toEqual([
      'smartphones',
      'laptops',
    ]);

    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      'https://dummyjson.test/products/9',
      undefined,
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'https://dummyjson.test/products/categories',
      undefined,
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      'https://dummyjson.test/products/category-list',
      undefined,
    );
  });

  describe('timeouts and retries (E4-T8)', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('rejects a hung request within the bounded timeout+retry window instead of hanging forever', async () => {
      const neverResolvingFetch = vi.fn(
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              reject(new Error('request aborted (timeout)'));
            });
          }),
      );

      const client = createDummyJsonClient({
        baseUrl: 'https://dummyjson.test',
        fetch: neverResolvingFetch,
        timeoutMs: 5000,
      });

      const resultPromise = client.getCategoryList();
      const assertion = expect(resultPromise).rejects.toThrow(
        'request aborted (timeout)',
      );

      // Two timeout cycles (the initial attempt plus one retry) plus the
      // backoff between them -- bounded, never a hang.
      await vi.advanceTimersByTimeAsync(5000 + 250 + 5000);

      await assertion;
      expect(neverResolvingFetch).toHaveBeenCalledTimes(2);
    });

    it('retries once on a 5xx response and succeeds on the second attempt', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(
          new Response('Service Unavailable', {
            status: 503,
            statusText: 'Service Unavailable',
          }),
        )
        .mockResolvedValueOnce(jsonResponse(['smartphones', 'laptops']));

      const client = createDummyJsonClient({
        baseUrl: 'https://dummyjson.test',
        fetch: fetchMock,
      });

      const resultPromise = client.getCategoryList();
      const assertion = expect(resultPromise).resolves.toEqual([
        'smartphones',
        'laptops',
      ]);

      await vi.advanceTimersByTimeAsync(250);

      await assertion;
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('does not retry a 4xx response', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response('Not Found', {
          status: 404,
          statusText: 'Not Found',
        }),
      );

      const client = createDummyJsonClient({
        baseUrl: 'https://dummyjson.test',
        fetch: fetchMock,
      });

      await expect(client.getCategoryList()).rejects.toThrow(/404/);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
