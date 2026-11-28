import { z } from 'zod';

export const AiFeatureSchema = z.enum([
  'translate',
  'suggest_tags',
  'research',
  'draft_bible',
  'synopsis',
  'outline',
  'write_chapter',
  'check_chapter',
  'rewrite',
  'canon_update',
  'visual_bible',
  'cover_prompts',
]);
export type AiFeature = z.infer<typeof AiFeatureSchema>;

export const SettingsAppSchema = z.object({
  schemaVersion: z.number().int().positive().default(1),
  clientAudioCacheMB: z.number().int().positive().default(500),
  driveFolders: z.object({
    root: z.string().min(1),
    library: z.string().min(1),
    private: z.string().min(1),
    inbox: z.string().min(1),
    backups: z.string().min(1),
  }),
});
export type SettingsApp = z.infer<typeof SettingsAppSchema>;

export const SettingsTtsSchema = z.object({
  providerChain: z.array(z.enum(['vieneu-gpu', 'vieneu-cpu'])).min(1),
  voiceProfileId: z.string().min(1),
  voiceId: z.string().min(1),
  prefetchOwner: z.number().int().positive().default(30),
  prefetchReader: z.number().int().positive().default(10),
  bundleSize: z.number().int().positive().default(4),
  readerDailyTtsQuota: z.number().int().positive().default(30),
  gpuOnlyWhenCharging: z.boolean().default(true),
});
export type SettingsTts = z.infer<typeof SettingsTtsSchema>;

export const SettingsAiSchema = z.object({
  models: z.partialRecord(AiFeatureSchema, z.array(z.string().min(1))).default({}),
  dailyTokenBudget: z.number().int().nonnegative(),
  featureBudgets: z.partialRecord(AiFeatureSchema, z.number().int().nonnegative()).default({}),
  rpm: z.record(z.string(), z.number().int().positive()).default({}),
  priceTable: z
    .record(z.string(), z.object({ inputPerM: z.number().nonnegative(), outputPerM: z.number().nonnegative() }))
    .default({}),
  freeTierWarning: z.boolean().default(true),
});
export type SettingsAi = z.infer<typeof SettingsAiSchema>;

export const WorkerSchema = z.object({
  id: z.string().min(1),
  lastSeenAt: z.string(),
  version: z.string().min(1),
  gpuOk: z.boolean(),
  charging: z.boolean(),
  currentJobId: z.string().optional(),
  queueDepth: z.number().int().nonnegative(),
  storageQuota: z
    .object({
      limitBytes: z.number().nonnegative(),
      usageBytes: z.number().nonnegative(),
    })
    .optional(),
  lastBackupAt: z.string().optional(),
  unexpectedDrivePerms: z.number().int().nonnegative().optional(),
});
export type WorkerStatus = z.infer<typeof WorkerSchema>;
