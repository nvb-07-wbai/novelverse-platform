import { z } from 'zod';
import { BibleEntryKindSchema, JsonPatchOpSchema, ResearchOutputSchema } from './ai.js';

export const StudioModeSchema = z.enum(['original', 'fanfic']);
export type StudioMode = z.infer<typeof StudioModeSchema>;

export const StudioProjectStatusSchema = z.enum(['draft', 'writing', 'published']);
export type StudioProjectStatus = z.infer<typeof StudioProjectStatusSchema>;

export const VisualStyleSchema = z.object({
  medium: z.string(),
  line: z.string(),
  palette: z.string(),
  lighting: z.string(),
  mood: z.string(),
  style_prompt: z.string(),
  negative_prompt: z.string(),
});
export type VisualStyle = z.infer<typeof VisualStyleSchema>;

export const CharacterCardSchema = z.object({
  character_id: z.string(),
  appearance: z.string(),
  outfit: z.string(),
  signature: z.string(),
  prompt_fragment: z.string(),
});
export type CharacterCard = z.infer<typeof CharacterCardSchema>;

export const CoverPromptOptionSchema = z.object({
  scene: z.string().min(1),
  character_ids: z.array(z.string()).default([]),
  note: z.string().default(''),
});
export type CoverPromptOption = z.infer<typeof CoverPromptOptionSchema>;

export const StudioProjectSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  mode: StudioModeSchema,
  genres: z.array(z.string()).default([]),
  targetChapters: z.number().int().positive(),
  status: StudioProjectStatusSchema.default('draft'),
  language: z.literal('vi').default('vi'),
  sourceStoryId: z.string().optional(),
  synopsis: z.string().optional(),
  synopsisOptions: z.array(z.string()).optional(),
  publishedStoryId: z.string().optional(),
  skillIds: z.array(z.string()).default([]),
  imagePromptsEnabled: z.boolean().default(false),
  coverAssetId: z.string().optional(),
  visualStyle: VisualStyleSchema.optional(),
  characterCards: z.array(CharacterCardSchema).default([]),
  coverPrompts: z.array(CoverPromptOptionSchema).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type StudioProject = z.infer<typeof StudioProjectSchema>;

export const SuggestionStateSchema = z.enum(['pending', 'kept', 'edited', 'dropped']);
export type SuggestionState = z.infer<typeof SuggestionStateSchema>;

export const BibleEntrySchema = z.object({
  id: z.string().min(1),
  kind: BibleEntryKindSchema,
  title: z.string().min(1),
  body: z.string().min(1),
  keys: z.array(z.string()).default([]),
  alwaysInclude: z.boolean().default(false),
  version: z.number().int().positive().default(1),
  suggestionState: SuggestionStateSchema.default('kept'),
  updatedAt: z.string(),
});
export type BibleEntry = z.infer<typeof BibleEntrySchema>;

export const ArcStatusSchema = z.enum(['planned', 'approved', 'writing', 'needs_review', 'done']);
export type ArcStatus = z.infer<typeof ArcStatusSchema>;

export const ChapterOutlineItemSchema = z.object({
  no: z.number().int().positive(),
  outline: z.string().min(1),
});
export type ChapterOutlineItem = z.infer<typeof ChapterOutlineItemSchema>;

export const ArcSchema = z.object({
  id: z.string().min(1),
  no: z.number().int().positive(),
  title: z.string().min(1),
  goal: z.string().min(1),
  ending: z.string().min(1),
  startChapter: z.number().int().positive(),
  endChapter: z.number().int().positive(),
  status: ArcStatusSchema.default('planned'),
  chapterOutlines: z.array(ChapterOutlineItemSchema).default([]),
});
export type Arc = z.infer<typeof ArcSchema>;

export const StudioChapterStatusSchema = z.enum([
  'planned',
  'drafted',
  'checked',
  'needs_rewrite',
  'needs_review',
  'accepted',
  'edited',
]);
export type StudioChapterStatus = z.infer<typeof StudioChapterStatusSchema>;

export const ChapterImagePromptSchema = z.object({
  scene: z.string().min(1),
  characterIds: z.array(z.string()).default([]),
  aspect: z.enum(['16:9', '2:3', '1:1']),
});
export type ChapterImagePrompt = z.infer<typeof ChapterImagePromptSchema>;

export const PendingRewriteSchema = z.object({
  text: z.string().min(1),
  rationale: z.string().min(1),
  violationIds: z.array(z.string()),
  createdAt: z.string(),
});
export type PendingRewrite = z.infer<typeof PendingRewriteSchema>;

export const StudioChapterSchema = z.object({
  no: z.number().int().positive(),
  arcId: z.string().min(1),
  title: z.string().min(1),
  text: z.string().default(''),
  textHash: z.string().default(''),
  wordCount: z.number().int().nonnegative().default(0),
  version: z.number().int().positive().default(1),
  summary: z.string().optional(),
  status: StudioChapterStatusSchema.default('planned'),
  needsRecheck: z.boolean().default(false),
  pendingRewrite: PendingRewriteSchema.nullish(),
  imagePrompts: z.array(ChapterImagePromptSchema).default([]),
  illustrationAssetIds: z.array(z.string()).default([]),
  updatedAt: z.string(),
});
export type StudioChapter = z.infer<typeof StudioChapterSchema>;

export const LedgerSchema = z.object({
  id: z.literal('current').default('current'),
  stale: z.boolean().default(false),
  version: z.number().int().nonnegative().default(0),
  lastChapterNo: z.number().int().nonnegative().default(0),
  characters: z.record(z.string(), z.unknown()).default({}),
  world: z.record(z.string(), z.unknown()).default({}),
  updatedAt: z.string(),
});
export type Ledger = z.infer<typeof LedgerSchema>;

export const LedgerDiffSchema = z.object({
  id: z.string().min(1),
  chapterNo: z.number().int().positive(),
  ops: z.array(JsonPatchOpSchema),
  applied: z.boolean().default(false),
  createdAt: z.string(),
});
export type LedgerDiff = z.infer<typeof LedgerDiffSchema>;

export const ViolationStatusSchema = z.enum(['open', 'fixed_chapter', 'accepted_canon', 'dismissed']);
export type ViolationStatus = z.infer<typeof ViolationStatusSchema>;

export const PendingCanonPatchSchema = z.object({
  entryId: z.string().min(1),
  isNew: z.boolean().default(false),
  kind: BibleEntryKindSchema,
  title: z.string().min(1),
  body: z.string().min(1),
  synopsisPatch: z.string().optional(),
  createdAt: z.string(),
});
export type PendingCanonPatch = z.infer<typeof PendingCanonPatchSchema>;

export const ViolationSchema = z.object({
  id: z.string().min(1),
  chapterNo: z.number().int().positive(),
  severity: z.enum(['critical', 'minor']),
  kind: z.enum(['rule', 'outline_deviation']).default('rule'),
  affectsArcEnding: z.boolean().optional(),
  ruleTitle: z.string().min(1),
  quote: z.string().default(''),
  explanation: z.string().min(1),
  suggestion: z.string().min(1),
  status: ViolationStatusSchema.default('open'),
  pendingCanonPatch: PendingCanonPatchSchema.nullish(),
  createdAt: z.string(),
});
export type Violation = z.infer<typeof ViolationSchema>;

export const ResearchReportSchema = z.object({
  id: z.string().min(1),
  useWeb: z.boolean().default(false),
  report: ResearchOutputSchema,
  createdAt: z.string(),
});
export type ResearchReport = z.infer<typeof ResearchReportSchema>;

export const MAX_SKILL_BYTES = 50 * 1024;

export function estimateSkillTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

export const SkillSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string().default(''),
  content: z.string().min(1),
  estTokens: z.number().int().nonnegative(),
  fileName: z.string().default('skill.md'),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Skill = z.infer<typeof SkillSchema>;
