import { z } from 'zod';

export const ShelfStatusSchema = z.enum(['reading', 'later', 'done', 'dropped']);
export type ShelfStatus = z.infer<typeof ShelfStatusSchema>;

export const ShelfSchema = z.object({
  storyId: z.string().min(1),
  status: ShelfStatusSchema,
  favorite: z.boolean().default(false),
  addedAt: z.string(),
});
export type ShelfItem = z.infer<typeof ShelfSchema>;
