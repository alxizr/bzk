import type {
  Product,
  ProductCard,
  ProductCategory,
  ProductCollection,
} from '@bzk/contracts';

import type {
  DummyJsonClient,
  DummyJsonClientOptions,
  DummyJsonCollectionQuery,
  DummyJsonCategoryWire,
  DummyJsonFetchLike,
  DummyJsonPagedResponseWire,
  DummyJsonProductWire,
  DummyJsonQueryParams,
} from './dummyjson-client.types.js';

const DEFAULT_BASE_URL = 'https://dummyjson.com';

export function createDummyJsonClient(
  options: DummyJsonClientOptions = {},
): DummyJsonClient {
  const fetchFn = options.fetch ?? globalThis.fetch;

  if (!fetchFn) {
    throw new Error(
      'Global fetch is not available. Provide a fetch implementation.',
    );
  }

  const baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL);
  const timeoutMs = options.timeoutMs;

  return {
    getProducts: async (query = {}) => {
      const payload = await requestCollection(
        baseUrl,
        fetchFn,
        timeoutMs,
        'products',
        buildCollectionQuery(query),
      );
      return toProductCollection(payload);
    },
    searchProducts: async (query, options = {}) => {
      const payload = await requestCollection(
        baseUrl,
        fetchFn,
        timeoutMs,
        'products/search',
        buildCollectionQuery(options, { q: query }),
      );
      return toProductCollection(payload);
    },
    getProductById: async (id) => {
      const payload = await requestJson<DummyJsonProductWire>(
        baseUrl,
        fetchFn,
        timeoutMs,
        `products/${id}`,
      );
      return toProduct(payload);
    },
    getCategories: async () => {
      const payload = await requestJson<DummyJsonCategoryWire[]>(
        baseUrl,
        fetchFn,
        timeoutMs,
        'products/categories',
      );
      return payload.map(toCategory);
    },
    getCategoryList: async () => {
      return requestJson<string[]>(
        baseUrl,
        fetchFn,
        timeoutMs,
        'products/category-list',
      );
    },
    getProductsByCategory: async (slug, query = {}) => {
      const payload = await requestCollection(
        baseUrl,
        fetchFn,
        timeoutMs,
        `products/category/${encodeURIComponent(slug)}`,
        buildCollectionQuery(query),
      );
      return toProductCollection(payload);
    },
  };
}

function buildCollectionQuery(
  query: DummyJsonCollectionQuery = {},
  extra: DummyJsonQueryParams = {},
): DummyJsonQueryParams {
  const params: DummyJsonQueryParams = {
    ...extra,
    limit: query.limit,
    skip: query.skip,
    sortBy: query.sortBy,
    order: query.order,
  };

  if (query.select && query.select.length > 0) {
    params.select = query.select.join(',');
  }

  return params;
}

async function requestCollection(
  baseUrl: string,
  fetchFn: DummyJsonFetchLike,
  timeoutMs: number | undefined,
  path: string,
  query?: DummyJsonQueryParams,
): Promise<DummyJsonPagedResponseWire<DummyJsonProductWire>> {
  return requestJson<DummyJsonPagedResponseWire<DummyJsonProductWire>>(
    baseUrl,
    fetchFn,
    timeoutMs,
    path,
    query,
  );
}

// E4-T8: bounded retry for network failures and 5xx responses only -- never
// for 4xx, which is a client-shaped error (bad id, bad slug) that retrying
// cannot fix. MAX_ATTEMPTS counts the initial try, so this is one retry.
const MAX_ATTEMPTS = 2;
const RETRY_BACKOFF_MS = 250;

type RequestAttemptResult<T> =
  { ok: true; value: T } | { ok: false; retryable: boolean; error: unknown };

async function requestJson<T>(
  baseUrl: string,
  fetchFn: DummyJsonFetchLike,
  timeoutMs: number | undefined,
  path: string,
  query?: DummyJsonQueryParams,
): Promise<T> {
  const url = createUrl(baseUrl, path, query);

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const result = await attemptRequestJson<T>(fetchFn, url, timeoutMs);

    if (result.ok) {
      return result.value;
    }

    if (!result.retryable || attempt === MAX_ATTEMPTS) {
      throw result.error;
    }

    await delay(RETRY_BACKOFF_MS * attempt);
  }

  // Unreachable: the loop above always returns or throws on its last
  // iteration. Present only so control-flow analysis sees every path covered.
  throw new Error(`Exhausted retries requesting ${url.toString()}`);
}

async function attemptRequestJson<T>(
  fetchFn: DummyJsonFetchLike,
  url: URL,
  timeoutMs: number | undefined,
): Promise<RequestAttemptResult<T>> {
  const controller = timeoutMs ? new AbortController() : undefined;
  const timeoutHandle = timeoutMs
    ? globalThis.setTimeout(() => controller?.abort(), timeoutMs)
    : undefined;

  try {
    const response = await fetchFn(
      url.toString(),
      controller ? { signal: controller.signal } : undefined,
    );

    if (!response.ok) {
      const error = new Error(
        `DummyJSON request failed (${response.status} ${response.statusText}) for ${url.toString()}`,
      );
      return { ok: false, retryable: response.status >= 500, error };
    }

    return { ok: true, value: (await response.json()) as T };
  } catch (error) {
    // A rejected fetch -- network failure, DNS failure, or our own
    // timeout-triggered abort -- is retryable; the upstream may simply have
    // been briefly unavailable or slow.
    return { ok: false, retryable: true, error };
  } finally {
    if (timeoutHandle !== undefined) {
      globalThis.clearTimeout(timeoutHandle);
    }
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    globalThis.setTimeout(resolve, ms);
  });
}

function createUrl(
  baseUrl: string,
  path: string,
  query?: DummyJsonQueryParams,
): URL {
  const url = new URL(path, `${baseUrl.replace(/\/+$/, '')}/`);

  if (!query) {
    return url;
  }

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) {
      continue;
    }

    if (Array.isArray(value)) {
      url.searchParams.set(key, value.join(','));
      continue;
    }

    url.searchParams.set(key, String(value));
  }

  return url;
}

function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.replace(/\/+$/, '');
}

function toProductCollection(
  payload: DummyJsonPagedResponseWire<DummyJsonProductWire>,
): ProductCollection {
  return {
    products: payload.products.map(toProductCard),
    total: payload.total,
    skip: payload.skip,
    limit: payload.limit,
  };
}

function toProduct(product: DummyJsonProductWire): Product {
  return {
    id: product.id,
    title: product.title,
    description: product.description,
    category: product.category,
    price: product.price,
    discountPercentage: toNullableNumber(product.discountPercentage),
    rating: toNullableNumber(product.rating),
    stock: toNullableNumber(product.stock),
    brand: toNullableString(product.brand),
    sku: toNullableString(product.sku),
    weight: toNullableNumber(product.weight),
    dimensions: product.dimensions
      ? {
          width: product.dimensions.width,
          height: product.dimensions.height,
          depth: product.dimensions.depth,
        }
      : null,
    warrantyInformation: toNullableString(product.warrantyInformation),
    shippingInformation: toNullableString(product.shippingInformation),
    availabilityStatus: toNullableString(product.availabilityStatus),
    tags: product.tags ?? [],
    images: product.images ?? [],
    thumbnail: product.thumbnail ?? product.images?.[0] ?? '',
  };
}

function toProductCard(product: DummyJsonProductWire): ProductCard {
  return {
    id: product.id,
    title: product.title,
    description: product.description,
    category: product.category,
    price: product.price,
    thumbnail: product.thumbnail ?? product.images?.[0] ?? '',
    brand: toNullableString(product.brand),
    rating: toNullableNumber(product.rating),
  };
}

function toCategory(category: DummyJsonCategoryWire): ProductCategory {
  return {
    slug: category.slug,
    name: category.name,
    url: category.url,
  };
}

function toNullableString(value: string | undefined): string | null {
  return value ?? null;
}

function toNullableNumber(value: number | undefined): number | null {
  return value ?? null;
}
