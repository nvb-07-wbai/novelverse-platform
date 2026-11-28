import { z } from 'zod';

export const ReaderThemeSchema = z.enum(['light', 'dark', 'sepia']);
export type ReaderTheme = z.infer<typeof ReaderThemeSchema>;

export const ReaderPrefsSchema = z.object({
  theme: ReaderThemeSchema.default('light'),
  fontSize: z.number().int().min(12).max(32).default(18),
  lineHeight: z.number().min(1.2).max(2.4).default(1.7),
  fontFamily: z.enum(['serif', 'sans']).default('serif'),
});
export type ReaderPrefs = z.infer<typeof ReaderPrefsSchema>;

export const ProfileSchema = z.object({
  uid: z.string().min(1),
  email: z.string().email().transform((v) => v.toLowerCase()),
  displayName: z.string().min(1),
  prefs: ReaderPrefsSchema.prefault({}),
  createdAt: z.string(),
  lastSeenAt: z.string(),
});
export type Profile = z.infer<typeof ProfileSchema>;
