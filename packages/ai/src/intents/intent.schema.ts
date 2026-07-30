import { z } from 'zod';

import type {
  CategoryIntent,
  ClarifyIntent,
  OffCatalogIntent,
  ProductIntent,
  ProductIntentTarget,
  ProductSortField,
  ProductSortOrder,
  ProductToolIntent,
  SearchIntent,
  SingleItemIntent,
  SortIntent,
  TotalIntent,
} from './intent.types.js';

const nonEmptyTextSchema = z.string().trim().min(1);
const sortFieldSchema = z.enum(['title', 'price', 'rating']);
const sortOrderSchema = z.enum(['asc', 'desc']);
const intentTargetSchema = z.enum(['catalog', 'search', 'category']);
// DummyJSON has no price filter query parameter (confirmed against its
// published OpenAPI spec -- price is only a selectable/sortable field, never a
// filter). priceMin/priceMax are therefore applied client-side, after fetch,
// in retrieval execution -- not sent to the API.
const priceBoundSchema = z.number().nonnegative();

export const searchIntentSchema: z.ZodType<SearchIntent> = z
  .object({
    kind: z.literal('search'),
    query: nonEmptyTextSchema,
    priceMin: priceBoundSchema.optional(),
    priceMax: priceBoundSchema.optional(),
  })
  .strict();

export const categoryIntentSchema: z.ZodType<CategoryIntent> = z
  .object({
    kind: z.literal('category'),
    category: nonEmptyTextSchema,
    priceMin: priceBoundSchema.optional(),
    priceMax: priceBoundSchema.optional(),
  })
  .strict();

export const sortIntentSchema: z.ZodType<SortIntent> = z
  .object({
    kind: z.literal('sort'),
    target: intentTargetSchema,
    sortBy: sortFieldSchema,
    order: sortOrderSchema,
  })
  .strict();

const singleItemIntentBaseSchema = z
  .object({
    kind: z.literal('single-item'),
    productId: z.number().int().positive().optional(),
    productQuery: nonEmptyTextSchema.optional(),
  })
  .strict();

export const singleItemIntentSchema = singleItemIntentBaseSchema.refine(
  (value) => value.productId !== undefined || value.productQuery !== undefined,
  {
    message: 'single-item intents require either productId or productQuery',
  },
) as z.ZodType<SingleItemIntent>;

export const clarifyIntentSchema: z.ZodType<ClarifyIntent> = z
  .object({
    kind: z.literal('clarify'),
    question: nonEmptyTextSchema,
    missingInformation: z.array(nonEmptyTextSchema).min(1),
  })
  .strict();

export const offCatalogIntentSchema: z.ZodType<OffCatalogIntent> = z
  .object({
    kind: z.literal('off-catalog'),
    requestedThing: nonEmptyTextSchema,
    reason: nonEmptyTextSchema,
    suggestion: nonEmptyTextSchema.optional(),
  })
  .strict();

export const totalIntentSchema: z.ZodType<TotalIntent> = z
  .object({
    kind: z.literal('total'),
  })
  .strict();

export const productIntentSchema = z.union([
  searchIntentSchema,
  categoryIntentSchema,
  sortIntentSchema,
  singleItemIntentSchema,
  clarifyIntentSchema,
  offCatalogIntentSchema,
]) as z.ZodType<ProductIntent>;

// What the tool accepts: every retrieval intent, plus `total`, which resolves
// to no DummyJSON request at all. `.strict()` on the total member matters here
// -- it stops the model from smuggling its own item list or precomputed sum
// into the call, which is the whole point of moving totalling into code.
export const productToolIntentSchema = z.union([
  productIntentSchema,
  totalIntentSchema,
]) as z.ZodType<ProductToolIntent>;

export function parseProductIntent(input: unknown): ProductIntent {
  return productIntentSchema.parse(input);
}

export function parseProductToolIntent(input: unknown): ProductToolIntent {
  return productToolIntentSchema.parse(input);
}

export function isProductIntentTarget(
  value: string,
): value is ProductIntentTarget {
  return intentTargetSchema.safeParse(value).success;
}

export function isProductSortField(value: string): value is ProductSortField {
  return sortFieldSchema.safeParse(value).success;
}

export function isProductSortOrder(value: string): value is ProductSortOrder {
  return sortOrderSchema.safeParse(value).success;
}
