import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { QuotaError } from '../ai/gateway.js';
import { getAdminDb } from '../data/firestore.js';
import type { DriveClient } from '../storage/drive.js';
import { createTranslateHandlers } from './translate.js';

async function clearTranslateFixtures() {
  const db = getAdminDb();
  for (const col of ['stories', 'assets']) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) {
      if (col === 'stories') {
        for (const sub of ['chapters', 'glossary']) {
          const s = await d.ref.collection(sub).get();
          for (const c of s.docs) await c.ref.delete();
        }
      }
      await d.ref.delete();
    }
  }
}

function makeFakeDrive(rawText: string): DriveClient {
  return {
    uploadFile: vi.fn(async (_f, _n, body) => ({
      fileId: 'vi-file-1',
      bytes: body.byteLength,
      sha256: 'sha-vi',
    })),
    moveFile: vi.fn(),
    trashFile: vi.fn(),
    shareFolder: vi.fn(),
    unshareFolder: vi.fn(),
    listPermissions: vi.fn(async () => []),
    downloadFile: vi.fn(async () => Buffer.from(rawText, 'utf8')),
    listFolderFiles: vi.fn(async () => []),
    storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
    ensureFolders: vi.fn(),
  };
}

describe('translate job & glossary (T3.4)', () => {
  beforeEach(async () => {
    await clearTranslateFixtures();
    const db = getAdminDb();
    await db.doc('settings/app').set({
      schemaVersion: 1,
      clientAudioCacheMB: 500,
      driveFolders: { root: 'r', library: 'lib', private: 'priv', inbox: 'in', backups: 'bak' },
    });
    await db.doc('stories/s1').set({
      id: 's1',
      title: 'Tiên Lộ',
      author: 'A',
      description: '',
      status: 'ongoing',
      origin: 'imported',
      visibility: 'private',
      language: 'vi',
      sourceLanguage: 'zh',
      chapterCount: 2,
      audioReadyCount: 0,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('stories/s1/glossary/thanh-van').set({
      id: 'thanh-van',
      source: '青云门',
      target: 'Thanh Vân Môn',
      type: 'place',
      status: 'approved',
      firstChapter: 1,
    });
    await db.doc('assets/raw-1').set({ driveFileId: 'df-raw-1' });
    await db.doc('assets/raw-2').set({ driveFileId: 'df-raw-2' });
    await db.doc('stories/s1/chapters/0001').set({
      no: 1,
      title: 'C1',
      state: 'raw_only',
      rawAssetId: 'raw-1',
      translation: { status: 'none' },
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('stories/s1/chapters/0002').set({
      no: 2,
      title: 'C2',
      state: 'raw_only',
      rawAssetId: 'raw-2',
      translation: { status: 'none' },
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
  });

  afterAll(async () => {
    await clearTranslateFixtures();
  });

  it('includes approved glossary terms, pauses on QuotaError, and resumes with Ollama from checkpoint (AC-07.1..AC-07.3)', async () => {
    const drive = makeFakeDrive('青云门弟子');
    const generateFn = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          translated_text: 'Đệ tử Thanh Vân Môn xuất phát.',
          new_terms: [{ source: '韩立', target: 'Hàn Lập', type: 'person' }],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 10, costUsd: 0, latencyMs: 5 },
      })
      .mockRejectedValueOnce(new QuotaError('daily quota exhausted'));

    const ollamaFn = vi.fn(async () => 'Đệ tử Thanh Vân Môn tiếp tục tu luyện.');
    const handlers = createTranslateHandlers(drive, {
      generateFn: generateFn as never,
      ollamaFn,
    });

    const checkpoints: unknown[] = [];
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async (c: unknown) => {
        checkpoints.push(c);
      }),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    const paused = await handlers.translate(
      {
        id: 'tr-1',
        type: 'translate',
        payload: { storyId: 's1', from: 1, to: 2, engine: 'gemini', retranslate: false },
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

    expect(paused.status).toBe('paused_quota');
    expect(generateFn.mock.calls[0]?.[0].system).toContain('青云门 => Thanh Vân Môn');

    const db = getAdminDb();
    const ch1 = (await db.doc('stories/s1/chapters/0001').get()).data();
    expect(ch1?.state).toBe('ok');
    expect((await db.doc('stories/s1/glossary/han-lap').get()).data()?.status).toBe('suggested');

    // Resume from checkpoint { doneUpTo: 1 } with engine: ollama -> translates chapter 2 only
    const resumed = await handlers.translate(
      {
        id: 'tr-1',
        type: 'translate',
        payload: { storyId: 's1', from: 1, to: 2, engine: 'ollama', retranslate: false },
        checkpoint: checkpoints.at(-1),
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
    expect(resumed).toEqual({ status: 'done', result: { translated: 1 } });
    expect(ollamaFn).toHaveBeenCalledTimes(1);
    const ch2 = (await db.doc('stories/s1/chapters/0002').get()).data();
    expect(ch2?.translation?.engine).toBe('ollama');
  });
});
