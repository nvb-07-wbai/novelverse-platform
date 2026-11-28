import { z } from 'zod';

export const ProgressModeSchema = z.enum(['read', 'listen']);
export type ProgressMode = z.infer<typeof ProgressModeSchema>;

export const ProgressSchema = z.object({
  uid: z.string().min(1),
  storyId: z.string().min(1),
  chapterNo: z.number().int().positive(),
  mode: ProgressModeSchema,
  scrollRatio: z.number().min(0).max(1),
  positionSec: z.number().nonnegative(),
  updatedAt: z.string(),
});
export type Progress = z.infer<typeof ProgressSchema>;
