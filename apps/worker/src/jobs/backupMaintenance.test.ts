import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../data/firestore.js';
import type { DriveClient } from '../storage/drive.js';
import { createBackupHandlers, restoreFirestoreBackupZip } from './backup.js';
import { createMaintenanceHandlers } from './maintenance.js';

async function clearAllBackupFixtures() {
  const db = getAdminDb();
  for (const col of await db.listCollections()) {
    const snap = await col.get();
    for (const d of snap.docs) {
      for (const sub of await d.ref.listCollections()) {
        const subSnap = await sub.get();
        for (const c of subSnap.docs) await c.ref.delete();
      }
      await d.ref.delete();
    }
  }
}

function makeFakeDrive(): DriveClient {
  const files: { fileId: string; name: string; bytes: number; mimeType: string }[] = [];
  return {
    uploadFile: vi.fn(async (_f, name, body, mimeType) => {
      const fileId = `bak-${files.length + 1}`;
      files.push({ fileId, name, bytes: body.byteLength, mimeType });
      return { fileId, bytes: body.byteLength, sha256: 'sha' };
    }),
    moveFile: vi.fn(),
    trashFile: vi.fn(),
    shareFolder: vi.fn(),
    unshareFolder: vi.fn(),
    listPermissions: vi.fn(async () => [
      { id: '1', type: 'user', role: 'owner', emailAddress: 'owner@example.com' },
      { id: '2', type: 'user', role: 'reader', emailAddress: 'stranger@evil.com' },
    ]),
    downloadFile: vi.fn(async () => Buffer.from('')),
    listFolderFiles: vi.fn(async () => [...files]),
    storageQuota: vi.fn(async () => ({ limitBytes: 15_000_000_000, usageBytes: 5_000_000_000 })),
    ensureFolders: vi.fn(),
  };
}

const baseJob = {
  status: 'running' as const,
  priority: 1,
  attempts: 0,
  maxAttempts: 3,
  runAfter: '2026-11-27T00:00:00.000Z',
  createdBy: 'owner-uid',
  createdAt: '2026-11-27T00:00:00.000Z',
};

const ctx = {
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
  progress: vi.fn(async () => undefined),
  checkpoint: vi.fn(async () => undefined),
  isCancelled: vi.fn(async () => false),
  signal: new AbortController().signal,
};

describe('backup, restore & maintenance (T6.1)', () => {
  beforeEach(async () => {
    await clearAllBackupFixtures();
    const db = getAdminDb();
    await db.doc('settings/app').set({
      schemaVersion: 1,
      clientAudioCacheMB: 500,
      driveFolders: { root: 'r', library: 'lib', private: 'priv', inbox: 'in', backups: 'bak' },
    });
  });

  afterAll(async () => {
    await clearAllBackupFixtures();
  });

  it('creates zip backup without secrets and restores exact documents & subcollections (AC-11.3, AC-11.4, SEC-90)', async () => {
    const db = getAdminDb();
    await db.doc('stories/s1').set({ title: 'Truyện 1', visibility: 'shared' });
    await db.doc('stories/s1/chapters/0001').set({ no: 1, title: 'C1' });
    await db.doc('members/owner@example.com').set({ email: 'owner@example.com', role: 'owner', status: 'active' });

    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'nv-bak-'));
    try {
      const drive = makeFakeDrive();
      const { backup } = createBackupHandlers(drive, { backupDir: tmpDir, workerId: 'w-test' });
      const res = await backup({ ...baseJob, id: 'b1', type: 'backup', payload: {} }, ctx);
      expect(res.status).toBe('done');
      const zipPath = (res as { status: 'done'; result: { zipPath: string } }).result.zipPath;

      const zip = await JSZip.loadAsync(await fs.readFile(zipPath));
      const fileNames = Object.keys(zip.files);
      expect(fileNames).toContain('firestore/documents.jsonl');
      expect(fileNames).toContain('metadata.json');
      expect(fileNames.some((n) => n.includes('.env') || n.includes('sa.json') || n.includes('.secrets'))).toBe(false);

      // Wipe database, restore, and confirm subcollections & docs match
      await clearAllBackupFixtures();
      expect((await db.doc('stories/s1/chapters/0001').get()).exists).toBe(false);

      const restored = await restoreFirestoreBackupZip(zipPath, db);
      expect(restored.restoredDocs).toBe(4);
      expect((await db.doc('stories/s1').get()).data()?.title).toBe('Truyện 1');
      expect((await db.doc('stories/s1/chapters/0001').get()).data()?.title).toBe('C1');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('cleans old retention records and detects unexpected Drive permissions (SEC-32, DB §9)', async () => {
    const db = getAdminDb();
    await db.doc('members/owner@example.com').set({ email: 'owner@example.com', role: 'owner', status: 'active' });
    await db.doc('jobs/old-done').set({ status: 'done', createdAt: '2026-01-01T00:00:00.000Z' });
    await db.doc('jobs/recent-done').set({ status: 'done', createdAt: '2026-11-25T00:00:00.000Z' });
    await db.doc('aiCalls/old-call').set({ at: '2026-01-01T00:00:00.000Z' });

    const drive = makeFakeDrive();
    const { maintenance } = createMaintenanceHandlers(drive, {
      workerId: 'w-maint',
      nowMs: () => Date.parse('2026-11-28T00:00:00.000Z'),
    });
    const res = await maintenance({ ...baseJob, id: 'm1', type: 'maintenance', payload: {} }, ctx);
    expect(res.status).toBe('done');
    expect((await db.doc('jobs/old-done').get()).exists).toBe(false);
    expect((await db.doc('jobs/recent-done').get()).exists).toBe(true);
    expect((await db.doc('aiCalls/old-call').get()).exists).toBe(false);

    const wDoc = (await db.doc('workers/w-maint').get()).data();
    expect(wDoc?.unexpectedDrivePerms).toBe(1);
    expect(wDoc?.storageQuota?.usageBytes).toBe(5_000_000_000);
  });
});
