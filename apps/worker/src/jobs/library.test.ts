import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../data/firestore.js';
import { clearJobsForTests } from '../data/jobs.js';
import { clearHandlersForTests } from '../runner/handlers.js';
import type { DriveClient } from '../storage/drive.js';
import { createLibraryHandlers } from './library.js';

function createFakeDrive(): DriveClient {
  return {
    uploadFile: vi.fn(),
    moveFile: vi.fn(),
    trashFile: vi.fn(),
    shareFolder: vi.fn(async () => undefined),
    unshareFolder: vi.fn(async () => undefined),
    listPermissions: vi.fn(async () => []),
    downloadFile: vi.fn(),
    listFolderFiles: vi.fn(async () => []),
    storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 100 })),
    ensureFolders: vi.fn(),
  };
}

describe('worker library share/unshare jobs (T1.5)', () => {
  beforeEach(async () => {
    clearHandlersForTests();
    await clearJobsForTests();
    await getAdminDb().doc('settings/app').delete();
    await getAdminDb().doc('members/friend@example.com').set({
      email: 'friend@example.com',
      role: 'reader',
      status: 'active',
      driveShared: false,
      invitedAt: '2026-11-27T00:00:00.000Z',
    });
  });

  afterAll(async () => {
    await clearJobsForTests();
  });

  it('shares library with role reader and type user (never anyone) and updates driveShared = true (AC-01.2, SEC-30)', async () => {
    const drive = createFakeDrive();
    const handlers = createLibraryHandlers(drive);
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    const res = await handlers.share_library(
      {
        id: 'share_library:friend@example.com',
        type: 'share_library',
        payload: { email: 'friend@example.com' },
        status: 'running',
        priority: 1,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'owner-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      },
      ctx,
    );

    expect(res.status).toBe('done');
    expect(drive.shareFolder).toHaveBeenCalledWith('friend@example.com');
    const memberSnap = await getAdminDb().doc('members/friend@example.com').get();
    expect(memberSnap.data()?.driveShared).toBe(true);
  });

  it('unshares library and sets driveShared = false (AC-01.3)', async () => {
    await getAdminDb().doc('members/friend@example.com').update({ driveShared: true, status: 'revoked' });
    const drive = createFakeDrive();
    const handlers = createLibraryHandlers(drive);
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    await handlers.unshare_library(
      {
        id: 'unshare_library:friend@example.com',
        type: 'unshare_library',
        payload: { email: 'friend@example.com' },
        status: 'running',
        priority: 1,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'owner-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      },
      ctx,
    );

    expect(drive.unshareFolder).toHaveBeenCalledWith('friend@example.com');
    const memberSnap = await getAdminDb().doc('members/friend@example.com').get();
    expect(memberSnap.data()?.driveShared).toBe(false);
  });
});
