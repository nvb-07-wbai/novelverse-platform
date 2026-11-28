import { z } from 'zod';

export const ChapterStateSchema = z.enum(['ok', 'locked', 'missing', 'raw_only']);
export type ChapterState = z.infer<typeof ChapterStateSchema>;

export const ChapterTranslationSchema = z.object({
  status: z.enum(['none', 'done', 'failed']),
  engine: z.enum(['gemini', 'ollama']).optional(),
});
export type ChapterTranslation = z.infer<typeof ChapterTranslationSchema>;

export const ChapterAudioSchema = z.object({
  status: z.enum(['none', 'queued', 'ready', 'stale', 'failed']),
  audioKey: z.string().optional(),
});
export type ChapterAudio = z.infer<typeof ChapterAudioSchema>;

export const ChapterSchema = z.object({
  no: z.number().int().positive(),
  title: z.string().min(1),
  state: ChapterStateSchema,
  textAssetId: z.string().optional(),
  rawAssetId: z.string().optional(),
  textHash: z.string().optional(),
  wordCount: z.number().int().nonnegative().optional(),
  sourceUrl: z.string().url().optional(),
  translation: ChapterTranslationSchema.default({ status: 'none' }),
  audio: ChapterAudioSchema.default({ status: 'none' }),
  illustrationAssetIds: z.array(z.string()).optional(),
  updatedAt: z.string(),
});
export type Chapter = z.infer<typeof ChapterSchema>;
