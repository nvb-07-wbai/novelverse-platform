import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../data/firestore.js';
import type { DriveClient } from '../storage/drive.js';
import { createLibraryHandlers } from './library.js';

async function clearAdminFixtures() {
  const db = getAdminDb();
  for (const col of ['stories', 'assets', 'catalog', 'auditLog']) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) {
      if (col === 'stories') {
        const chaps = await d.ref.collection('chapters').get();
        for (const c of chaps.docs) await c.ref.delete();
      }
      await d.ref.delete();
    }
  }
}

describe('library visibility, delete_story & derived guard (T3.5)', () => {
  beforeEach(async () => {
    await clearAdminFixtures();
    await getAdminDb().doc('settings/app').set({
      schemaVersion: 1,
      clientAudioCacheMB: 500,
      driveFolders: { root: 'r', library: 'lib', private: 'priv', inbox: 'in', backups: 'bak' },
    });
  });

  afterAll(async () => {
    await clearAdminFixtures();
  });

  it('moves Drive files on set_visibility, blocks unconfirmed derived sharing (AC-09.9), and trashes on delete_story (SEC-75)', async () => {
    const db = getAdminDb();
    await db.doc('stories/s-derived').set({
      id: 's-derived',
      title: 'Derived',
      author: 'Owner',
      description: '',
      status: 'ongoing',
      origin: 'derived',
      visibility: 'private',
      language: 'vi',
      sourceLanguage: 'vi',
      chapterCount: 1,
      audioReadyCount: 0,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('assets/a1').set({
      id: 'a1',
      kind: 'chapter_text',
      driveFileId: 'df-1',
      folder: 'private',
      mime: 'text/plain',
      bytes: 100,
      sha256: 'abc',
      storyId: 's-derived',
      createdAt: '2026-11-27T00:00:00.000Z',
    });

    const moveFile = vi.fn(async () => undefined);
    const trashFile = vi.fn(async () => undefined);
    const drive: DriveClient = {
      uploadFile: vi.fn(),
      moveFile,
      trashFile,
      shareFolder: vi.fn(),
      unshareFolder: vi.fn(),
      listPermissions: vi.fn(async () => []),
      downloadFile: vi.fn(),
      listFolderFiles: vi.fn(async () => []),
      storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
      ensureFolders: vi.fn(),
    };

    const handlers = createLibraryHandlers(drive);
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    await expect(
      handlers.set_visibility(
        {
          id: 'vis-1',
          type: 'set_visibility',
          payload: { storyId: 's-derived', visibility: 'shared' },
          status: 'running',
          priority: 1,
          attempts: 0,
          maxAttempts: 3,
          runAfter: '2026-11-27T00:00:00.000Z',
          createdBy: 'owner-uid',
          createdAt: '2026-11-27T00:00:00.000Z',
        },
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    await handlers.set_visibility(
      {
        id: 'vis-2',
        type: 'set_visibility',
        payload: { storyId: 's-derived', visibility: 'shared', confirmDerived: true },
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
    expect(moveFile).toHaveBeenCalledWith('df-1', 'priv', 'lib');
    expect((await db.doc('assets/a1').get()).data()?.folder).toBe('library');

    await handlers.delete_story(
      {
        id: 'delete_story:s-derived',
        type: 'delete_story',
        payload: { storyId: 's-derived' },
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
    expect(trashFile).toHaveBeenCalledWith('df-1');
    expect((await db.doc('stories/s-derived').get()).exists).toBe(false);
    expect((await db.collection('auditLog').get()).size).toBe(1);
  });
});
