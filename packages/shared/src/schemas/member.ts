import { z } from 'zod';

export const MemberRoleSchema = z.enum(['owner', 'reader']);
export type MemberRole = z.infer<typeof MemberRoleSchema>;

export const MemberStatusSchema = z.enum(['active', 'revoked']);
export type MemberStatus = z.infer<typeof MemberStatusSchema>;

export const MemberSchema = z.object({
  email: z.string().email().transform((v) => v.toLowerCase()),
  role: MemberRoleSchema,
  status: MemberStatusSchema,
  driveShared: z.boolean(),
  invitedAt: z.string(),
  uid: z.string().optional(),
});
export type Member = z.infer<typeof MemberSchema>;
