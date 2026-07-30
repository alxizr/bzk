import { z } from 'zod';

export const productCardSchema = z.object({
  id: z.number(),
  title: z.string(),
  description: z.string(),
  category: z.string(),
  price: z.number(),
  thumbnail: z.string(),
  brand: z.string().nullable(),
  rating: z.number().nullable(),
});

export type ProductCard = z.infer<typeof productCardSchema>;

// Post-E4-T6/E4-T11: a single turn can make more than one tool call (E4-T5's
// decomposition of a compound request, e.g. "shoes and shirts"). Each
// successful call becomes its own group so the UI can render every need's
// results, not just one of them -- flattening into a single products array
// was the bug the user reported live: "renders only one group."
export const productWidgetGroupSchema = z.object({
  query: z.string().nullable(),
  products: z.array(productCardSchema),
});

export type ProductWidgetGroup = z.infer<typeof productWidgetGroupSchema>;

export const productWidgetSchema = z.object({
  kind: z.literal('product-results'),
  title: z.string(),
  groups: z.array(productWidgetGroupSchema),
});

export const productToolRequestOutputSchema = z.object({
  kind: z.literal('request'),
  products: z.array(productCardSchema),
});
