import type {
  Product,
  ProductCategory,
  ProductCollection,
  ProductSearchInput,
} from '@bzk/contracts';

export type DummyJsonSortBy = Exclude<ProductSearchInput['sortBy'], null>;
export type DummyJsonProductField = keyof DummyJsonProductWire;

export type DummyJsonQueryValue =
  string | number | readonly string[] | undefined;
export type DummyJsonQueryParams = Record<string, DummyJsonQueryValue>;

export interface DummyJsonFetchLike {
  (input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

export interface DummyJsonClientOptions {
  baseUrl?: string;
  fetch?: DummyJsonFetchLike;
  timeoutMs?: number;
}

export interface DummyJsonCollectionQuery {
  limit?: number;
  skip?: number;
  select?: readonly DummyJsonProductField[];
  sortBy?: DummyJsonSortBy;
  order?: ProductSearchInput['order'];
}

export interface DummyJsonClient {
  getProducts(options?: DummyJsonCollectionQuery): Promise<ProductCollection>;
  searchProducts(
    query: string,
    options?: DummyJsonCollectionQuery,
  ): Promise<ProductCollection>;
  getProductById(id: number): Promise<Product>;
  getCategories(): Promise<ProductCategory[]>;
  getCategoryList(): Promise<string[]>;
  getProductsByCategory(
    slug: string,
    options?: DummyJsonCollectionQuery,
  ): Promise<ProductCollection>;
}

export interface DummyJsonProductDimensionsWire {
  width: number;
  height: number;
  depth: number;
}

export interface DummyJsonProductWire {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  discountPercentage?: number;
  rating?: number;
  stock?: number;
  tags?: string[];
  brand?: string;
  sku?: string;
  weight?: number;
  dimensions?: DummyJsonProductDimensionsWire;
  warrantyInformation?: string;
  shippingInformation?: string;
  availabilityStatus?: string;
  images?: string[];
  thumbnail?: string;
}

export interface DummyJsonPagedResponseWire<TItem> {
  products: TItem[];
  total: number;
  skip: number;
  limit: number;
}

export interface DummyJsonCategoryWire {
  slug: string;
  name: string;
  url: string;
}
