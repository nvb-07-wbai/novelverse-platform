import { getAuth } from 'firebase-admin/auth';
import { MemberSchema, type Member, type MemberRole } from '@novelverse/shared';
import type { AppLogger } from '../log.js';
import { JobError } from '../runner/handlers.js';
import { getAdminApp, getAdminDb } from './firestore.js';

function extractAuthErrorCode(err: unknown): string | undefined {
  if (!err || typeof err !== 'object') return undefined;
  const obj = err as { code?: unknown; errorInfo?: { code?: unknown } };
  if (typeof obj.code === 'string' && obj.code) return obj.code;
  if (typeof obj.errorInfo?.code === 'string' && obj.errorInfo.code) return obj.errorInfo.code;
  return undefined;
}

function sanitizeAuthErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err);
  return raw
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED_KEY]')
    .slice(0, 180);
}

export async function isOwnerUid(uid: string, log?: Pick<AppLogger, 'warn'>): Promise<boolean> {
  if (!uid) return false;
  let email: string | undefined;
  let emailVerified = false;
  let disabled = false;
  try {
    const user = await getAuth(getAdminApp()).getUser(uid);
    email = user.email;
    emailVerified = user.emailVerified;
    disabled = user.disabled;
  } catch (err) {
    const code = extractAuthErrorCode(err);
    if (code === 'auth/user-not-found') {
      return false;
    }
    const sanitized = sanitizeAuthErrorMessage(err);
    log?.warn({ uid, authCode: code ?? 'unknown', detail: sanitized }, 'Firebase Auth getUser failed temporarily');
    throw new JobError(
      'TRANSIENT',
      `Firebase Auth lookup failed${code ? ` (${code})` : ''}: ${sanitized}`,
    );
  }
  if (disabled || !emailVerified || !email) return false;
  const member = await getMember(email);
  return Boolean(member && member.status === 'active' && member.role === 'owner');
}

export async function upsertMember(email: string, role: MemberRole): Promise<Member> {
  const normalized = email.trim().toLowerCase();
  const member = MemberSchema.parse({
    email: normalized,
    role,
    status: 'active',
    driveShared: role === 'owner',
    invitedAt: new Date().toISOString(),
  });
  await getAdminDb().doc(`members/${normalized}`).set(member, { merge: true });
  return member;
}

export async function setMemberDriveShared(email: string, driveShared: boolean): Promise<void> {
  const normalized = email.trim().toLowerCase();
  await getAdminDb().doc(`members/${normalized}`).update({ driveShared });
}

export async function getMember(email: string): Promise<Member | null> {
  const snap = await getAdminDb().doc(`members/${email.trim().toLowerCase()}`).get();
  if (!snap.exists) return null;
  const parsed = MemberSchema.safeParse(snap.data());
  return parsed.success ? parsed.data : null;
}
