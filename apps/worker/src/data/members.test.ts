import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from './firestore.js';
import { isOwnerUid, upsertMember } from './members.js';

const authMock = vi.hoisted(() => ({
  getUser: vi.fn(),
}));

vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    getUser: authMock.getUser,
  }),
}));

describe('worker members & Firebase Auth verification (N-2, F-2)', () => {
  beforeEach(async () => {
    authMock.getUser.mockReset();
    const db = getAdminDb();
    const snap = await db.collection('members').get();
    for (const d of snap.docs) await d.ref.delete();
    await upsertMember('owner@example.com', 'owner');
  });

  afterAll(async () => {
    const db = getAdminDb();
    const snap = await db.collection('members').get();
    for (const d of snap.docs) await d.ref.delete();
  });

  it('returns true for verified active Owner and false for unverified, disabled, or missing users', async () => {
    authMock.getUser.mockResolvedValueOnce({
      uid: 'u-owner',
      email: 'Owner@Example.com',
      emailVerified: true,
      disabled: false,
    });
    expect(await isOwnerUid('u-owner')).toBe(true);

    authMock.getUser.mockResolvedValueOnce({
      uid: 'u-unverified',
      email: 'owner@example.com',
      emailVerified: false,
      disabled: false,
    });
    expect(await isOwnerUid('u-unverified')).toBe(false);

    authMock.getUser.mockResolvedValueOnce({
      uid: 'u-disabled',
      email: 'owner@example.com',
      emailVerified: true,
      disabled: true,
    });
    expect(await isOwnerUid('u-disabled')).toBe(false);

    authMock.getUser.mockRejectedValueOnce(
      Object.assign(new Error('There is no user record'), { code: 'auth/user-not-found' }),
    );
    expect(await isOwnerUid('u-missing')).toBe(false);
  });

  it('throws TRANSIENT JobError and logs sanitized detail on network or service outages (F-2)', async () => {
    const warn = vi.fn();

    authMock.getUser.mockRejectedValueOnce(
      Object.assign(new Error('Network error with Bearer secret-token-123'), { code: 'app/network-error' }),
    );
    await expect(isOwnerUid('u-owner', { warn })).rejects.toMatchObject({
      code: 'TRANSIENT',
    });
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        uid: 'u-owner',
        authCode: 'app/network-error',
        detail: expect.stringContaining('Bearer [REDACTED]'),
      }),
      expect.any(String),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-token-123');

    authMock.getUser.mockRejectedValueOnce(
      Object.assign(new Error('Internal error'), { errorInfo: { code: 'auth/internal-error' } }),
    );
    await expect(isOwnerUid('u-owner', { warn })).rejects.toMatchObject({
      code: 'TRANSIENT',
    });
  });
});
