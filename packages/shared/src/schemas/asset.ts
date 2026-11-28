import { z } from 'zod';

export const AssetKindSchema = z.enum([
  'chapter_text',
  'chapter_raw',
  'audio',
  'cover',
  'illustration',
  'inbox',
  'backup',
]);
export type AssetKind = z.infer<typeof AssetKindSchema>;

export const DriveFolderSchema = z.enum(['library', 'private', 'backups']);
export type DriveFolder = z.infer<typeof DriveFolderSchema>;

export const AssetSchema = z.object({
  id: z.string().min(1),
  kind: AssetKindSchema,
  driveFileId: z.string().min(1),
  folder: DriveFolderSchema,
  mime: z.string().min(1),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().min(1),
  storyId: z.string().optional(),
  createdAt: z.string(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const AudioAssetSchema = z.object({
  audioKey: z.string().min(1),
  assetId: z.string().min(1),
  textHash: z.string().min(1),
  providerId: z.string().min(1),
  modelVersion: z.string().min(1),
  voiceId: z.string().min(1),
  durationSec: z.number().nonnegative(),
  createdAt: z.string(),
});
export type AudioAsset = z.infer<typeof AudioAssetSchema>;
