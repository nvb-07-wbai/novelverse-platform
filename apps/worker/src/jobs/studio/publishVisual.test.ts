import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../../data/firestore.js';
import type { DriveClient } from '../../storage/drive.js';
import { createStudioPublishHandlers } from './publish.js';
import { createStudioVisualHandlers } from './visual.js';

async function clearPublishFixtures() {
  const db = getAdminDb();
  for (const col of ['studioProjects', 'stories', 'assets', 'jobs', 'catalog']) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) {
      if (col === 'studioProjects') {
        for (const sub of ['chapters', 'bible']) {
          const s = await d.ref.collection(sub).get();
          for (const c of s.docs) await c.ref.delete();
        }
      }
      if (col === 'stories') {
        const s = await d.ref.collection('chapters').get();
        for (const c of s.docs) await c.ref.delete();
      }
      await d.ref.delete();
    }
  }
}

function makeFakeDrive(): DriveClient {
  let seq = 1;
  return {
    uploadFile: vi.fn(async (_f, _n, body) => ({
      fileId: `df-${seq++}`,
      bytes: body.byteLength,
      sha256: `sha-${seq}`,
    })),
    moveFile: vi.fn(),
    trashFile: vi.fn(),
    shareFolder: vi.fn(),
    unshareFolder: vi.fn(),
    listPermissions: vi.fn(async () => []),
    downloadFile: vi.fn(async () => Buffer.from('')),
    listFolderFiles: vi.fn(async () => []),
    storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
    ensureFolders: vi.fn(),
  };
}

function makeMinimalWebp(): string {
  const buf = Buffer.alloc(24);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(16, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8 ', 12, 'ascii');
  return buf.toString('base64');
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

describe('studio publish & visual handlers (T5.1..T5.2)', () => {
  beforeEach(async () => {
    await clearPublishFixtures();
    const db = getAdminDb();
    await db.doc('settings/app').set({
      schemaVersion: 1,
      clientAudioCacheMB: 500,
      driveFolders: { root: 'r', library: 'lib', private: 'priv', inbox: 'in', backups: 'bak' },
    });
    await db.doc('studioProjects/p1').set({
      id: 'p1',
      title: 'Kiếm Vũ',
      mode: 'fanfic',
      sourceStoryId: 'orig-1',
      genres: ['Kiếm Hiệp'],
      targetChapters: 2,
      status: 'writing',
      language: 'vi',
      skillIds: [],
      imagePromptsEnabled: true,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('studioProjects/p1/chapters/0001').set({
      no: 1,
      arcId: 'arc-01',
      title: 'Chương 1',
      text: 'Bản xuất bản đầu tiên.',
      textHash: 'hash-v1',
      wordCount: 4,
      status: 'checked',
      needsRecheck: false,
      imagePrompts: [],
      illustrationAssetIds: [],
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
  });

  afterAll(async () => {
    await clearPublishFixtures();
  });

  it('requires confirmDerived for shared derived projects and marks changed audio stale on republish (AC-09.8, AC-09.9)', async () => {
    const drive = makeFakeDrive();
    const { studio_publish } = createStudioPublishHandlers(drive);

    await expect(
      studio_publish(
        {
          ...baseJob,
          id: 'pub-0',
          type: 'studio_publish',
          payload: { projectId: 'p1', visibility: 'shared' },
        },
        ctx,
      ),
    ).rejects.toThrow(/confirmDerived/);

    const pub1 = await studio_publish(
      {
        ...baseJob,
        id: 'pub-1',
        type: 'studio_publish',
        payload: { projectId: 'p1', visibility: 'shared', confirmDerived: true },
      },
      ctx,
    );
    expect(pub1.status).toBe('done');

    const db = getAdminDb();
    const storySnap = await db.doc('stories/kiem-vu').get();
    expect(storySnap.data()?.origin).toBe('derived');
    expect(storySnap.data()?.visibility).toBe('shared');

    // Simulate ready audio on chapter 1, then edit studio chapter text without publishing yet (AC-09.8)
    await db.doc('stories/kiem-vu/chapters/0001').update({
      audio: { status: 'ready', audioKey: 'k1' },
    });
    await db.doc('studioProjects/p1/chapters/0001').update({
      text: 'Bản sửa trong Studio chưa xuất bản.',
      textHash: 'hash-v2',
    });
    expect((await db.doc('stories/kiem-vu/chapters/0001').get()).data()?.textHash).toBe('hash-v1');

    // Republish pushes change and marks old audio stale
    await studio_publish(
      {
        ...baseJob,
        id: 'pub-2',
        type: 'studio_publish',
        payload: { projectId: 'p1', visibility: 'shared', confirmDerived: true },
      },
      ctx,
    );
    const libCh = (await db.doc('stories/kiem-vu/chapters/0001').get()).data();
    expect(libCh?.textHash).toBe('hash-v2');
    expect(libCh?.audio?.status).toBe('stale');
  });

  it('validates WebP upload <= 700 KB and scrubs dataBase64 from job doc (AC-10.3)', async () => {
    const db = getAdminDb();
    const drive = makeFakeDrive();
    const handlers = createStudioVisualHandlers(drive, {
      generateFn: vi
        .fn()
        .mockResolvedValueOnce({
          data: {
            visual_style: {
              medium: 'ink',
              line: 'clean',
              palette: 'blue',
              lighting: 'soft',
              mood: 'calm',
              style_prompt: 'wuxia',
              negative_prompt: 'blur',
            },
            character_cards: [],
          },
          usage: { model: 'gemini-2.5-flash', inputTokens: 1, outputTokens: 1, costUsd: 0, latencyMs: 1 },
        })
        .mockResolvedValueOnce({
          data: { options: [{ scene: 'Hero at gate', character_ids: [], note: 'bold' }] },
          usage: { model: 'gemini-2.5-flash', inputTokens: 1, outputTokens: 1, costUsd: 0, latencyMs: 1 },
        }) as never,
    });

    await handlers.studio_visual_bible(
      { ...baseJob, id: 'vb-1', type: 'studio_visual_bible', payload: { projectId: 'p1' } },
      ctx,
    );
    await handlers.studio_cover_prompts(
      { ...baseJob, id: 'cp-1', type: 'studio_cover_prompts', payload: { projectId: 'p1' } },
      ctx,
    );
    expect((await db.doc('studioProjects/p1').get()).data()?.coverPrompts).toHaveLength(1);

    await db.doc('jobs/up-img-1').set({
      ...baseJob,
      id: 'up-img-1',
      type: 'upload_image',
      payload: { projectId: 'p1', chapterNo: 1, asCover: false, dataBase64: makeMinimalWebp() },
    });

    await handlers.upload_image(
      {
        ...baseJob,
        id: 'up-img-1',
        type: 'upload_image',
        payload: { projectId: 'p1', chapterNo: 1, asCover: false, dataBase64: makeMinimalWebp() },
      },
      ctx,
    );
    const scrubbedJob = (await db.doc('jobs/up-img-1').get()).data();
    expect(scrubbedJob?.payload?.dataBase64).toBe('[uploaded]');
    expect((await db.doc('studioProjects/p1/chapters/0001').get()).data()?.illustrationAssetIds).toHaveLength(1);

    // Non-WebP bytes rejected
    await expect(
      handlers.upload_image(
        {
          ...baseJob,
          id: 'up-img-bad',
          type: 'upload_image',
          payload: {
            projectId: 'p1',
            asCover: true,
            dataBase64: Buffer.from('not-a-webp-image').toString('base64'),
          },
        },
        ctx,
      ),
    ).rejects.toThrow(/WebP/);
  });
});
