import type { ProductCard } from './product.schema.js';

export interface ProductDimensions {
  width: number;
  height: number;
  depth: number;
}

export interface Product {
  id: number;
  title: string;
  description: string;
  category: string;
  price: number;
  discountPercentage: number | null;
  rating: number | null;
  stock: number | null;
  brand: string | null;
  sku: string | null;
  weight: number | null;
  dimensions: ProductDimensions | null;
  warrantyInformation: string | null;
  shippingInformation: string | null;
  availabilityStatus: string | null;
  tags: string[];
  images: string[];
  thumbnail: string;
}

export interface ProductSearchInput {
  query: string;
  limit: number;
  skip: number;
  sortBy: 'title' | 'price' | 'rating' | null;
  order: 'asc' | 'desc';
}

export interface ProductCollection {
  products: ProductCard[];
  total: number;
  skip: number;
  limit: number;
}

export interface ProductCategory {
  slug: string;
  name: string;
  url: string;
}
