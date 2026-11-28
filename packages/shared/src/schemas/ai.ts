import { z } from 'zod';
import { AiFeatureSchema } from './settings.js';
import { GlossaryTermTypeSchema, TagGroupSchema } from './story.js';

export const AiOutcomeSchema = z.enum(['ok', 'quota', 'invalid_output', 'safety', 'error']);
export type AiOutcome = z.infer<typeof AiOutcomeSchema>;

export const AiCallSchema = z.object({
  id: z.string().min(1),
  at: z.string(),
  feature: AiFeatureSchema,
  model: z.string().min(1),
  jobId: z.string().min(1),
  projectId: z.string().optional(),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
  outcome: AiOutcomeSchema,
  latencyMs: z.number().nonnegative(),
});
export type AiCall = z.infer<typeof AiCallSchema>;

export const AiUsageBucketSchema = z.object({
  tokens: z.number().int().nonnegative(),
  costUsd: z.number().nonnegative(),
});

export const AiUsageDailySchema = z.object({
  date: z.string(),
  byModel: z.record(z.string(), AiUsageBucketSchema).default({}),
  byFeature: z.record(z.string(), AiUsageBucketSchema).default({}),
  totalTokens: z.number().int().nonnegative().default(0),
  totalCostUsd: z.number().nonnegative().default(0),
});
export type AiUsageDaily = z.infer<typeof AiUsageDailySchema>;

export const TranslateOutputSchema = z.object({
  translated_text: z.string().min(1),
  new_terms: z
    .array(
      z.object({
        source: z.string().min(1),
        target: z.string().min(1),
        type: GlossaryTermTypeSchema,
      }),
    )
    .default([]),
});

export const SuggestTagsOutputSchema = z.object({
  tags: z.array(
    z.object({
      id: z.string().optional(),
      name: z.string().min(1),
      group: TagGroupSchema,
      confidence: z.number().min(0).max(1),
    }),
  ),
});

export const ResearchOutputSchema = z.object({
  common_tropes: z.array(z.string()),
  overused_tropes: z.array(z.string()),
  power_systems: z.array(z.object({ name: z.string(), tiers: z.array(z.string()) })),
  opening_patterns: z.array(z.string()),
  pacing_notes: z.string(),
  risks: z.array(z.string()),
});

export const BibleEntryKindSchema = z.enum([
  'hard_rule',
  'character',
  'power_system',
  'world',
  'faction',
  'item',
  'timeline',
  'style',
  'visual_style',
  'other',
]);
export type BibleEntryKind = z.infer<typeof BibleEntryKindSchema>;

export const DraftBibleOutputSchema = z.object({
  entries: z.array(
    z.object({
      kind: BibleEntryKindSchema,
      title: z.string().min(1),
      body: z.string().min(1),
      keys: z.array(z.string()).default([]),
      always_include: z.boolean().default(false),
    }),
  ),
});

export const SynopsisOutputSchema = z.object({
  options: z.tuple([z.string(), z.string(), z.string()]),
});

export const StoryOutlineOutputSchema = z.object({
  arcs: z.array(
    z.object({
      title: z.string().min(1),
      goal: z.string().min(1),
      ending: z.string().min(1),
      chapters_estimate: z.number().int().positive(),
    }),
  ),
});

export const ArcOutlineOutputSchema = z.object({
  chapters: z.array(
    z.object({
      no: z.number().int().positive(),
      outline: z.string().min(1),
    }),
  ),
});

export const WriteChapterOutputSchema = z.object({
  title: z.string().min(1),
  text: z.string().min(1),
});

export const JsonPatchOpSchema = z.object({
  op: z.enum(['add', 'replace', 'remove']),
  path: z.string().min(1),
  value: z.unknown().optional(),
});
export type JsonPatchOp = z.infer<typeof JsonPatchOpSchema>;

export const CheckChapterOutputSchema = z.object({
  violations: z.array(
    z.object({
      severity: z.enum(['critical', 'minor']),
      rule_title: z.string().min(1),
      quote: z.string().max(300),
      explanation: z.string().min(1),
      suggestion: z.string().min(1),
    }),
  ),
  outline_deviation: z.object({
    deviates: z.boolean(),
    affects_arc_ending: z.boolean(),
    explanation: z.string(),
  }),
  summary: z.string().min(1),
  ledger_diff: z.array(JsonPatchOpSchema).default([]),
  new_entities: z
    .array(z.object({ kind: z.string(), name: z.string(), note: z.string() }))
    .default([]),
  appearance_changes: z
    .array(z.object({ character_id: z.string(), change: z.string() }))
    .default([]),
  image_prompts: z
    .array(
      z.object({
        scene: z.string().min(1),
        character_ids: z.array(z.string()),
        aspect: z.enum(['16:9', '2:3', '1:1']),
      }),
    )
    .optional(),
});

export const RewriteOutputSchema = z.object({
  text: z.string().min(1),
  rationale: z.string().min(1),
});

export const CanonUpdateOutputSchema = z.object({
  entry_patch: z.object({ title: z.string().min(1), body: z.string().min(1) }),
  synopsis_patch: z.string().optional(),
  arc_patches: z
    .array(z.object({ arc_id: z.string(), field: z.string(), value: z.string() }))
    .optional(),
});

export const VisualBibleOutputSchema = z.object({
  visual_style: z.object({
    medium: z.string(),
    line: z.string(),
    palette: z.string(),
    lighting: z.string(),
    mood: z.string(),
    style_prompt: z.string(),
    negative_prompt: z.string(),
  }),
  character_cards: z.array(
    z.object({
      character_id: z.string(),
      appearance: z.string(),
      outfit: z.string(),
      signature: z.string(),
      prompt_fragment: z.string(),
    }),
  ),
});

export const CoverPromptsOutputSchema = z.object({
  options: z.array(
    z.object({
      scene: z.string().min(1),
      character_ids: z.array(z.string()),
      note: z.string(),
    }),
  ),
});
