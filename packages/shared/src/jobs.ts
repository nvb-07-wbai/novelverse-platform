import { z } from 'zod';

export const RETRY_BACKOFF_MIN = [1, 5, 30] as const;

export const JobStatusSchema = z.enum([
  'queued',
  'running',
  'done',
  'failed',
  'needs_input',
  'paused_quota',
  'cancelled',
]);
export type JobStatus = z.infer<typeof JobStatusSchema>;

export const ErrorCodeSchema = z.enum([
  'TRANSIENT',
  'DRIVE_ERROR',
  'TTS_UNAVAILABLE',
  'QUOTA_GEMINI',
  'QUOTA_READER_TTS',
  'FORBIDDEN',
  'UNSUPPORTED_SITE',
  'SOURCE_BLOCKED',
  'SOURCE_CHANGED',
  'MODEL_OUTPUT_INVALID',
  'SAFETY_BLOCKED',
  'INVALID_PAYLOAD',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

const PERMANENT_ERRORS = new Set<ErrorCode>([
  'QUOTA_READER_TTS',
  'FORBIDDEN',
  'UNSUPPORTED_SITE',
  'SOURCE_BLOCKED',
  'SOURCE_CHANGED',
  'MODEL_OUTPUT_INVALID',
  'SAFETY_BLOCKED',
  'INVALID_PAYLOAD',
]);

export function isPermanent(code: ErrorCode): boolean {
  return PERMANENT_ERRORS.has(code);
}

const nonEmpty = z.string().min(1);
const posInt = z.number().int().positive();

export const PayloadSchemas = {
  share_library: z.object({ email: z.string().email() }),
  unshare_library: z.object({ email: z.string().email() }),
  upload_import: z.object({
    inboxAssetId: nonEmpty,
    format: z.enum(['txt', 'epub']),
    title: z.string().optional(),
    author: z.string().optional(),
    chapterPattern: z.string().optional(),
  }),
  list_inbox: z.object({}),
  import: z.object({ url: z.string().url(), mergeIntoStoryId: z.string().optional() }),
  check_update: z.object({ storyId: nonEmpty }),
  translate: z.object({
    storyId: nonEmpty,
    from: posInt,
    to: posInt,
    engine: z.enum(['gemini', 'ollama']),
    retranslate: z.boolean(),
  }),
  suggest_tags: z.object({ storyId: nonEmpty }),
  tts: z.object({ storyId: nonEmpty, chapterNo: posInt }),
  tts_range: z.object({ storyId: nonEmpty, from: posInt, to: posInt }),
  set_visibility: z.object({
    storyId: nonEmpty,
    visibility: z.enum(['private', 'shared']),
    confirmDerived: z.literal(true).optional(),
  }),
  delete_story: z.object({ storyId: nonEmpty }),
  rebuild_catalog: z.object({}),
  studio_research: z.object({ projectId: nonEmpty, useWeb: z.boolean().default(false) }),
  studio_draft_bible: z.object({ projectId: nonEmpty, researchId: nonEmpty }),
  studio_synopsis: z.object({ projectId: nonEmpty }),
  studio_outline: z.object({
    projectId: nonEmpty,
    scope: z.enum(['story', 'arc']),
    arcId: z.string().optional(),
  }),
  studio_write_arc: z.object({ projectId: nonEmpty, arcId: nonEmpty }),
  studio_rewrite: z.object({
    projectId: nonEmpty,
    chapterNo: posInt,
    instructions: nonEmpty,
    violationIds: z.array(nonEmpty),
  }),
  studio_canon_update: z.object({ projectId: nonEmpty, violationId: nonEmpty }),
  studio_recheck: z.object({ projectId: nonEmpty, from: posInt, to: posInt }),
  studio_visual_bible: z.object({ projectId: nonEmpty, styleHint: z.string().optional() }),
  studio_cover_prompts: z.object({ projectId: nonEmpty }),
  studio_publish: z.object({
    projectId: nonEmpty,
    visibility: z.enum(['private', 'shared']),
    confirmDerived: z.literal(true).optional(),
  }),
  upload_image: z.object({
    projectId: nonEmpty,
    chapterNo: posInt.optional(),
    asCover: z.boolean(),
    dataBase64: z.string().min(1).max(1_000_000),
  }),
  backup: z.object({}),
  maintenance: z.object({}),
} as const;

export type JobType = keyof typeof PayloadSchemas;
export type PayloadOf<T extends JobType> = z.infer<(typeof PayloadSchemas)[T]>;
