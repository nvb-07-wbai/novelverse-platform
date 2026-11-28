import { z } from 'zod';

export const StoryStatusSchema = z.enum(['ongoing', 'completed', 'dropped']);
export type StoryStatus = z.infer<typeof StoryStatusSchema>;

export const StoryOriginSchema = z.enum(['imported', 'uploaded', 'studio', 'derived']);
export type StoryOrigin = z.infer<typeof StoryOriginSchema>;

export const StoryVisibilitySchema = z.enum(['private', 'shared']);
export type StoryVisibility = z.infer<typeof StoryVisibilitySchema>;

export const TagGroupSchema = z.enum(['genre', 'setting', 'protagonist', 'trope', 'tone', 'custom']);
export type TagGroup = z.infer<typeof TagGroupSchema>;

export const TagSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  group: TagGroupSchema,
});
export type Tag = z.infer<typeof TagSchema>;

export const StorySourceSchema = z.object({
  url: z.string().url(),
  site: z.string().min(1),
  lastCheckedAt: z.string().optional(),
  lastSeenChapter: z.number().int().nonnegative().optional(),
});
export type StorySource = z.infer<typeof StorySourceSchema>;

export const StoryTagRefSchema = z.object({
  id: z.string().min(1),
  aiSuggested: z.boolean(),
  approved: z.boolean(),
});
export type StoryTagRef = z.infer<typeof StoryTagRefSchema>;

export const StorySchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  author: z.string().min(1),
  description: z.string(),
  status: StoryStatusSchema,
  origin: StoryOriginSchema,
  visibility: StoryVisibilitySchema,
  language: z.string().min(1),
  sourceLanguage: z.string().min(1),
  coverAssetId: z.string().optional(),
  sourceProjectId: z.string().optional(),
  sources: z.array(StorySourceSchema).default([]),
  tags: z.array(StoryTagRefSchema).default([]),
  chapterCount: z.number().int().nonnegative().default(0),
  audioReadyCount: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Story = z.infer<typeof StorySchema>;

export const GlossaryTermTypeSchema = z.enum(['person', 'place', 'skill', 'realm', 'item', 'other']);
export type GlossaryTermType = z.infer<typeof GlossaryTermTypeSchema>;

export const GlossaryTermSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  target: z.string().min(1),
  type: GlossaryTermTypeSchema,
  status: z.enum(['approved', 'suggested']),
  firstChapter: z.number().int().positive(),
});
export type GlossaryTerm = z.infer<typeof GlossaryTermSchema>;
