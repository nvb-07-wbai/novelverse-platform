import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';
import { collectAllDocuments, restoreSerializedDocuments } from '../data/backupData.js';
import { getAdminDb } from '../data/firestore.js';
import { getDriveFolders } from '../data/stories.js';
import { registerHandler, type Handler } from '../runner/handlers.js';
import type { DriveClient } from '../storage/drive.js';

const KEEP_BACKUPS = 8;

export async function exportFirestoreBackupZip(params: {
  db?: Parameters<typeof collectAllDocuments>[0];
  backupDir: string;
}): Promise<{ zipPath: string; docCount: number; bytes: number }> {
  const lines = await collectAllDocuments(params.db);
  const docCount = lines.length;

  const now = new Date();
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const fileName = `backup-${stamp}.zip`;

  const zip = new JSZip();
  zip.file('firestore/documents.jsonl', `${lines.join('\n')}${lines.length > 0 ? '\n' : ''}`);
  zip.file(
    'metadata.json',
    JSON.stringify({ exportedAt: now.toISOString(), docCount, secretsIncluded: false }, null, 2),
  );

  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  await fs.mkdir(params.backupDir, { recursive: true });
  const zipPath = path.join(params.backupDir, fileName);
  await fs.writeFile(zipPath, buffer);

  const existing = (await fs.readdir(params.backupDir))
    .filter((f) => f.startsWith('backup-') && f.endsWith('.zip'))
    .sort()
    .reverse();
  for (const old of existing.slice(KEEP_BACKUPS)) {
    await fs.unlink(path.join(params.backupDir, old)).catch(() => undefined);
  }

  return { zipPath, docCount, bytes: buffer.byteLength };
}

export async function restoreFirestoreBackupZip(
  zipPath: string,
  db?: Parameters<typeof restoreSerializedDocuments>[1],
): Promise<{ restoredDocs: number }> {
  const raw = await fs.readFile(zipPath);
  const zip = await JSZip.loadAsync(raw);
  const entry = zip.file('firestore/documents.jsonl');
  if (!entry) throw new Error('Invalid backup archive: missing firestore/documents.jsonl');

  const content = await entry.async('string');
  const lines = content.split('\n').filter((l) => l.trim().length > 0);
  const restoredDocs = await restoreSerializedDocuments(lines, db);
  return { restoredDocs };
}

export function resolveDefaultBackupDir(): string {
  return process.env.NV_BACKUP_DIR ?? path.resolve(process.cwd(), '../../backups');
}

export function createBackupHandlers(
  drive?: DriveClient,
  opts: { backupDir?: string; workerId?: string } = {},
) {
  const backup: Handler<'backup'> = async (_job, ctx) => {
    const db = getAdminDb();
    const backupDir = opts.backupDir ?? resolveDefaultBackupDir();
    const { zipPath, docCount, bytes } = await exportFirestoreBackupZip({ db, backupDir });

    if (drive) {
      const folders = await getDriveFolders();
      const body = await fs.readFile(zipPath);
      await drive.uploadFile(folders.backups, path.basename(zipPath), body, 'application/zip');

      const remote = (await drive.listFolderFiles(folders.backups))
        .filter((f) => f.name.startsWith('backup-') && f.name.endsWith('.zip'))
        .sort((a, b) => b.name.localeCompare(a.name));
      for (const old of remote.slice(KEEP_BACKUPS)) {
        await drive.trashFile(old.fileId);
      }
    }

    const now = new Date().toISOString();
    const workerId = opts.workerId ?? process.env.WORKER_ID ?? os.hostname();
    await db.doc(`workers/${workerId}`).set({ id: workerId, lastBackupAt: now }, { merge: true });
    await db.collection('auditLog').add({
      at: now,
      actorUid: 'worker',
      action: 'backup',
      target: path.basename(zipPath),
      detail: { docCount, bytes },
    });
    await ctx.progress(1, 1);
    return { status: 'done', result: { zipPath, docCount, bytes } };
  };

  return { backup };
}

export function registerBackupHandlers(drive: DriveClient): void {
  const h = createBackupHandlers(drive);
  registerHandler('backup', h.backup);
}
