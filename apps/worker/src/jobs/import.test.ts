import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../data/firestore.js';
import type { ChapterRef, SourceAdapter } from '../sources/adapter.js';
import { SourceError } from '../sources/politeFetch.js';
import type { DriveClient } from '../storage/drive.js';
import { createImportHandlers } from './import.js';

async function clearImportDb() {
  const db = getAdminDb();
  for (const col of ['stories', 'assets', 'catalog']) {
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

function makeFakeDrive(): DriveClient {
  let seq = 0;
  return {
    uploadFile: vi.fn(async (_f, _n, body) => {
      seq += 1;
      return { fileId: `df-${seq}`, bytes: body.byteLength, sha256: `sha-${seq}` };
    }),
    moveFile: vi.fn(),
    trashFile: vi.fn(),
    shareFolder: vi.fn(),
    unshareFolder: vi.fn(),
    listPermissions: vi.fn(async () => []),
    downloadFile: vi.fn(),
    listFolderFiles: vi.fn(async () => []),
    storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
    ensureFolders: vi.fn(),
  };
}

describe('import & check_update jobs (T3.1)', () => {
  beforeEach(async () => {
    await clearImportDb();
    await getAdminDb().doc('settings/app').set({
      schemaVersion: 1,
      clientAudioCacheMB: 500,
      driveFolders: { root: 'r', library: 'lib', private: 'priv', inbox: 'in', backups: 'bak' },
    });
  });

  afterAll(async () => {
    await clearImportDb();
  });

  it('skips locked chapters without fetching, saves zh raw_only, and checks updates incrementally (AC-06.1, AC-06.5)', async () => {
    const fetchChapter = vi.fn(async (ref: ChapterRef) => `Nội dung ${ref.no}`);
    const adapter: SourceAdapter = {
      site: 'biquge',
      domains: ['biquge.com'],
      minDelayMs: 2500,
      fetchStory: async () => ({
        title: 'Tiên Lộ',
        author: 'Vong Ngữ',
        description: 'Mô tả',
        sourceTags: ['Tiên Hiệp'],
        status: 'ongoing',
        language: 'zh',
      }),
      listChapters: async () => [
        { no: 1, title: 'Ch1', url: 'https://biquge.com/1/1', locked: false },
        { no: 2, title: 'Ch2', url: 'https://biquge.com/1/2', locked: true },
      ],
      fetchChapter,
    };

    const drive = makeFakeDrive();
    const handlers = createImportHandlers(drive, [adapter]);
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    const res = await handlers.import(
      {
        id: 'imp-1',
        type: 'import',
        payload: { url: 'https://biquge.com/book/1' },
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

    expect(fetchChapter).toHaveBeenCalledTimes(1);
    const storyId = (res as { status: 'done'; result: { storyId: string } }).result.storyId;
    const db = getAdminDb();
    expect((await db.doc(`stories/${storyId}`).get()).data()?.visibility).toBe('private');
    expect((await db.doc(`stories/${storyId}/chapters/0001`).get()).data()?.state).toBe('raw_only');
    expect((await db.doc(`stories/${storyId}/chapters/0002`).get()).data()?.state).toBe('locked');

    // check_update sees chapter 3 only
    adapter.listChapters = async () => [
      { no: 1, title: 'Ch1', url: 'https://biquge.com/1/1', locked: false },
      { no: 2, title: 'Ch2', url: 'https://biquge.com/1/2', locked: true },
      { no: 3, title: 'Ch3', url: 'https://biquge.com/1/3', locked: false },
    ];
    fetchChapter.mockClear();

    const upd = await handlers.check_update(
      {
        id: `check_update:${storyId}`,
        type: 'check_update',
        payload: { storyId },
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

    expect(fetchChapter).toHaveBeenCalledTimes(1);
    expect((upd as { status: 'done'; result: { newChapters: number } }).result.newChapters).toBe(1);
  });

  it('returns needs_input on duplicate title+author and resumes from checkpoint chapter 51 (AC-06.4)', async () => {
    const db = getAdminDb();
    await db.doc('stories/existing-1').set({
      id: 'existing-1',
      title: 'Phàm Nhân',
      author: 'Vong Ngữ',
      description: '',
      status: 'ongoing',
      origin: 'imported',
      visibility: 'private',
      language: 'vi',
      sourceLanguage: 'vi',
      sources: [],
      tags: [],
      chapterCount: 50,
      audioReadyCount: 0,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });

    const fetchChapter = vi.fn(async (ref: ChapterRef) => `Text ${ref.no}`);
    const adapter: SourceAdapter = {
      site: 'truyenfull',
      domains: ['truyenfull.vn'],
      minDelayMs: 2500,
      fetchStory: async () => ({
        title: 'Phàm Nhân',
        author: 'Vong Ngữ',
        description: '',
        sourceTags: [],
        status: 'ongoing',
        language: 'vi',
      }),
      listChapters: async () =>
        Array.from({ length: 52 }, (_, i) => ({
          no: i + 1,
          title: `Ch ${i + 1}`,
          url: `https://truyenfull.vn/b/${i + 1}`,
          locked: false,
        })),
      fetchChapter,
    };

    const handlers = createImportHandlers(makeFakeDrive(), [adapter]);
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    const dup = await handlers.import(
      {
        id: 'imp-dup',
        type: 'import',
        payload: { url: 'https://truyenfull.vn/b' },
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
    expect(dup.status).toBe('needs_input');

    // Merge with checkpoint doneUpTo = 50 -> fetches only 51 and 52
    await handlers.import(
      {
        id: 'imp-merge',
        type: 'import',
        payload: { url: 'https://truyenfull.vn/b', mergeIntoStoryId: 'existing-1' },
        checkpoint: { doneUpTo: 50 },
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
    expect(fetchChapter).toHaveBeenCalledTimes(2);
    expect(fetchChapter.mock.calls.map((c) => c[0].no)).toEqual([51, 52]);
  });

  it('propagates SOURCE_BLOCKED as permanent JobError (AC-06.2)', async () => {
    const adapter: SourceAdapter = {
      site: 'truyenfull',
      domains: ['truyenfull.vn'],
      minDelayMs: 2500,
      fetchStory: async () => {
        throw new SourceError('SOURCE_BLOCKED', '403');
      },
      listChapters: async () => [],
      fetchChapter: async () => '',
    };
    const handlers = createImportHandlers(makeFakeDrive(), [adapter]);
    await expect(
      handlers.import(
        {
          id: 'imp-blk',
          type: 'import',
          payload: { url: 'https://truyenfull.vn/blocked' },
          status: 'running',
          priority: 1,
          attempts: 0,
          maxAttempts: 3,
          runAfter: '2026-11-27T00:00:00.000Z',
          createdBy: 'owner-uid',
          createdAt: '2026-11-27T00:00:00.000Z',
        },
        {
          log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
          progress: vi.fn(async () => undefined),
          checkpoint: vi.fn(async () => undefined),
          isCancelled: vi.fn(async () => false),
          signal: new AbortController().signal,
        },
      ),
    ).rejects.toMatchObject({ code: 'SOURCE_BLOCKED' });
  });
});
