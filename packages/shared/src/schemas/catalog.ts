import { z } from 'zod';
import { StoryStatusSchema } from './story.js';

export const CatalogItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  author: z.string().min(1),
  tagIds: z.array(z.string()),
  status: StoryStatusSchema,
  coverAssetId: z.string().optional(),
  chapterCount: z.number().int().nonnegative(),
  audioReadyCount: z.number().int().nonnegative(),
  updatedAt: z.string(),
});
export type CatalogItem = z.infer<typeof CatalogItemSchema>;

export const CatalogSchema = z.object({
  version: z.number().int().nonnegative(),
  updatedAt: z.string(),
  items: z.array(CatalogItemSchema),
});
export type Catalog = z.infer<typeof CatalogSchema>;
