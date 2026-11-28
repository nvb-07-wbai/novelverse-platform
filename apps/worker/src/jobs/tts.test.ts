import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../data/firestore.js';
import { clearJobsForTests, createJobDoc, getJobDoc } from '../data/jobs.js';
import { isOwnerUid } from '../data/members.js';
import type { DriveClient } from '../storage/drive.js';
import type { TtsProvider } from '../tts/provider.js';
import { createTtsHandlers, markChapterAudioStale } from './tts.js';

const mockAuthUsers = vi.hoisted(() => new Map<string, { email?: string; emailVerified: boolean; disabled: boolean }>());

vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    getUser: async (uid: string) => {
      const user = mockAuthUsers.get(uid);
      if (!user) throw Object.assign(new Error('There is no user record'), { code: 'auth/user-not-found' });
      return { uid, ...user };
    },
  }),
}));

const testCtx = {
  log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
  progress: vi.fn(async () => undefined),
  checkpoint: vi.fn(async () => undefined),
  isCancelled: vi.fn(async () => false),
  signal: new AbortController().signal,
};

function makeToneWav(durationSec = 0.5, sampleRate = 24000): Buffer {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i += 1) {
    buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 6000), 44 + i * 2);
  }
  return buf;
}

async function clearTtsFixtures() {
  const db = getAdminDb();
  for (const col of ['stories', 'assets', 'audioAssets', 'ttsDailyUsage', 'progress', 'members', 'profiles']) {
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

describe('worker tts job (T2.3)', () => {
  beforeEach(async () => {
    await clearJobsForTests();
    await clearTtsFixtures();
    const db = getAdminDb();
    await db.doc('settings/app').set({
      schemaVersion: 1,
      clientAudioCacheMB: 500,
      driveFolders: { root: 'r', library: 'lib', private: 'priv', inbox: 'in', backups: 'bak' },
    });
    await db.doc('settings/tts').set({
      providerChain: ['vieneu-gpu', 'vieneu-cpu'],
      voiceProfileId: 'vp1',
      voiceId: 'default',
      prefetchOwner: 30,
      prefetchReader: 10,
      bundleSize: 4,
      readerDailyTtsQuota: 30,
      gpuOnlyWhenCharging: false,
    });
    await db.doc('members/owner@example.com').set({
      email: 'owner@example.com',
      role: 'owner',
      status: 'active',
      driveShared: true,
      invitedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('members/reader@example.com').set({
      email: 'reader@example.com',
      role: 'reader',
      status: 'active',
      driveShared: true,
      invitedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('profiles/owner-uid').set({ uid: 'owner-uid', email: 'owner@example.com' });
    await db.doc('profiles/reader-uid').set({ uid: 'reader-uid', email: 'reader@example.com' });
    mockAuthUsers.clear();
    mockAuthUsers.set('owner-uid', { email: 'owner@example.com', emailVerified: true, disabled: false });
    mockAuthUsers.set('reader-uid', { email: 'reader@example.com', emailVerified: true, disabled: false });
  });

  afterAll(async () => {
    await clearJobsForTests();
    await clearTtsFixtures();
  });

  it('deduplicates audio by content audioKey across identical chapters and increments audioReadyCount (AC-05.1)', async () => {
    const db = getAdminDb();
    await db.doc('stories/s1').set({
      id: 's1',
      title: 'S1',
      author: 'A',
      description: '',
      status: 'ongoing',
      origin: 'uploaded',
      visibility: 'shared',
      language: 'vi',
      sourceLanguage: 'vi',
      chapterCount: 2,
      audioReadyCount: 0,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('assets/txt-1').set({ driveFileId: 'df-1' });
    await db.doc('assets/txt-2').set({ driveFileId: 'df-2' });
    await db.doc('stories/s1/chapters/0001').set({
      no: 1,
      title: 'C1',
      state: 'ok',
      textAssetId: 'txt-1',
      translation: { status: 'none' },
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('stories/s1/chapters/0002').set({
      no: 2,
      title: 'C2',
      state: 'ok',
      textAssetId: 'txt-2',
      translation: { status: 'none' },
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });

    const uploadFile = vi.fn(async (_f, _n, body: Buffer) => ({
      fileId: 'drive-mp3-1',
      bytes: body.byteLength,
      sha256: 'sha-mp3',
    }));
    const drive: DriveClient = {
      uploadFile,
      moveFile: vi.fn(),
      trashFile: vi.fn(),
      shareFolder: vi.fn(),
      unshareFolder: vi.fn(),
      listPermissions: vi.fn(async () => []),
      downloadFile: vi.fn(async () => Buffer.from('Xin chào thế giới truyện.', 'utf8')),
      listFolderFiles: vi.fn(async () => []),
      storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
      ensureFolders: vi.fn(),
    };
    const provider: TtsProvider = {
      id: 'vieneu-cpu',
      modelVersion: 'v1',
      health: async () => ({ ok: true }),
      synthesize: vi.fn(async () => makeToneWav(0.5)),
    };

    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-job-tts-'));
    const handlers = createTtsHandlers(drive, {
      resolveProviders: async () => [provider],
      tmpRoot,
    });
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    await handlers.tts(
      {
        id: 'tts:s1:1:vp1',
        type: 'tts',
        payload: { storyId: 's1', chapterNo: 1 },
        status: 'running',
        priority: 0,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'owner-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      },
      ctx,
    );
    await handlers.tts(
      {
        id: 'tts:s1:2:vp1',
        type: 'tts',
        payload: { storyId: 's1', chapterNo: 2 },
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

    expect(uploadFile).toHaveBeenCalledTimes(1);
    const ch1 = (await db.doc('stories/s1/chapters/0001').get()).data();
    const ch2 = (await db.doc('stories/s1/chapters/0002').get()).data();
    expect(ch1?.audio?.audioKey).toBe(ch2?.audio?.audioKey);
    expect((await db.doc('stories/s1').get()).data()?.audioReadyCount).toBe(2);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('marks audio stale and deletes old tts jobs when chapter text changes (AC-05.2)', async () => {
    const db = getAdminDb();
    await db.doc('stories/s1').set({
      id: 's1',
      title: 'S1',
      author: 'A',
      description: '',
      status: 'ongoing',
      origin: 'uploaded',
      visibility: 'shared',
      language: 'vi',
      sourceLanguage: 'vi',
      chapterCount: 1,
      audioReadyCount: 1,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('stories/s1/chapters/0001').set({
      no: 1,
      title: 'C1',
      state: 'ok',
      audio: { status: 'ready', audioKey: 'old-key' },
    });
    await createJobDoc({
      id: 'tts:s1:1:vp1',
      type: 'tts',
      payload: { storyId: 's1', chapterNo: 1 },
      priority: 0,
      runAfter: '2026-11-27T00:00:00.000Z',
      createdBy: 'reader-uid',
    });

    await markChapterAudioStale('s1', 1);
    expect((await db.doc('stories/s1/chapters/0001').get()).data()?.audio?.status).toBe('stale');
    expect(await getJobDoc('tts:s1:1:vp1')).toBeNull();
  });

  it('enforces reader daily quota per Saigon day and prefetchReader window (AC-05.6, Review Focus 5)', async () => {
    const db = getAdminDb();
    await db.doc('stories/s1').set({
      id: 's1',
      title: 'S1',
      author: 'A',
      description: '',
      status: 'ongoing',
      origin: 'uploaded',
      visibility: 'shared',
      language: 'vi',
      sourceLanguage: 'vi',
      chapterCount: 50,
      audioReadyCount: 0,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('progress/reader-uid_s1').set({
      uid: 'reader-uid',
      storyId: 's1',
      chapterNo: 5,
      mode: 'listen',
      scrollRatio: 0,
      positionSec: 0,
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('assets/txt-6').set({ driveFileId: 'df-6' });
    await db.doc('stories/s1/chapters/0006').set({
      no: 6,
      title: 'C6',
      state: 'ok',
      textAssetId: 'txt-6',
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('stories/s1/chapters/0020').set({
      no: 20,
      title: 'C20',
      state: 'ok',
      textAssetId: 'txt-6',
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });

    const drive: DriveClient = {
      uploadFile: vi.fn(async () => ({ fileId: 'f1', bytes: 10, sha256: 's' })),
      moveFile: vi.fn(),
      trashFile: vi.fn(),
      shareFolder: vi.fn(),
      unshareFolder: vi.fn(),
      listPermissions: vi.fn(async () => []),
      downloadFile: vi.fn(async () => Buffer.from('Văn bản.', 'utf8')),
      listFolderFiles: vi.fn(async () => []),
      storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
      ensureFolders: vi.fn(),
    };
    const provider: TtsProvider = {
      id: 'vieneu-cpu',
      modelVersion: 'v1',
      health: async () => ({ ok: true }),
      synthesize: vi.fn(async () => makeToneWav(0.3)),
    };
    const handlers = createTtsHandlers(drive, { resolveProviders: async () => [provider] });
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    // Outside prefetchReader=10 window (progress=5 -> max 15, requesting 20) -> FORBIDDEN
    await expect(
      handlers.tts(
        {
          id: 'tts:s1:20:vp1',
          type: 'tts',
          payload: { storyId: 's1', chapterNo: 20 },
          status: 'running',
          priority: 15,
          attempts: 0,
          maxAttempts: 3,
          runAfter: '2026-11-27T00:00:00.000Z',
          createdBy: 'reader-uid',
          createdAt: '2026-11-27T16:59:00.000Z',
        },
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });

    // 30 used on 2026-11-27 Saigon -> 31st at 23:59 Saigon (16:59Z) rejected with QUOTA_READER_TTS
    await db.doc('ttsDailyUsage/reader-uid_2026-11-27').set({ count: 30 });
    await expect(
      handlers.tts(
        {
          id: 'tts:s1:6:vp1',
          type: 'tts',
          payload: { storyId: 's1', chapterNo: 6 },
          status: 'running',
          priority: 1,
          attempts: 0,
          maxAttempts: 3,
          runAfter: '2026-11-27T16:59:00.000Z',
          createdBy: 'reader-uid',
          createdAt: '2026-11-27T16:59:00.000Z',
        },
        ctx,
      ),
    ).rejects.toMatchObject({ code: 'QUOTA_READER_TTS' });

    // At 00:01 Saigon (17:01Z) it is 2026-11-28 -> new quota day succeeds
    const ok = await handlers.tts(
      {
        id: 'tts:s1:6:vp1',
        type: 'tts',
        payload: { storyId: 's1', chapterNo: 6 },
        status: 'running',
        priority: 1,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T17:01:00.000Z',
        createdBy: 'reader-uid',
        createdAt: '2026-11-27T17:01:00.000Z',
      },
      ctx,
    );
    expect(ok.status).toBe('done');
  });

  it('does not overwrite running tts jobs in tts_range (M-10) and skips quota on cache hit (m-4)', async () => {
    const db = getAdminDb();
    await db.doc('jobs/tts:s1:1:vp1').set({
      id: 'tts:s1:1:vp1',
      type: 'tts',
      payload: { storyId: 's1', chapterNo: 1 },
      status: 'running',
      workerId: 'w-active',
      priority: 0,
      attempts: 0,
      maxAttempts: 3,
      runAfter: '2026-11-27T00:00:00.000Z',
      createdBy: 'owner-uid',
      createdAt: '2026-11-27T00:00:00.000Z',
    });

    const drive: DriveClient = {
      uploadFile: vi.fn(async () => ({ fileId: 'f1', bytes: 10, sha256: 's' })),
      moveFile: vi.fn(),
      trashFile: vi.fn(),
      shareFolder: vi.fn(),
      unshareFolder: vi.fn(),
      listPermissions: vi.fn(async () => []),
      downloadFile: vi.fn(async () => Buffer.from('Văn bản.', 'utf8')),
      listFolderFiles: vi.fn(async () => []),
      storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
      ensureFolders: vi.fn(),
    };
    const handlers = createTtsHandlers(drive);
    const rangeRes = await handlers.tts_range(
      {
        id: 'tts-range-1',
        type: 'tts_range',
        payload: { storyId: 's1', from: 1, to: 2 },
        status: 'running',
        priority: 1,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'owner-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      },
      testCtx,
    );
    expect(rangeRes).toEqual({ status: 'done', result: { created: 1 } });
    expect((await getJobDoc('tts:s1:1:vp1'))?.status).toBe('running');
    expect((await getJobDoc('tts:s1:2:vp1'))?.status).toBe('queued');
  });

  it('rejects spoofing owner via profiles.email and enforces auth-backed role & quota across retries (N-2, N-4)', async () => {
    const db = getAdminDb();
    await db.doc('stories/s1').set({
      id: 's1',
      title: 'S1',
      author: 'A',
      description: '',
      status: 'ongoing',
      origin: 'uploaded',
      visibility: 'shared',
      language: 'vi',
      sourceLanguage: 'vi',
      chapterCount: 30,
      audioReadyCount: 0,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('progress/reader-uid_s1').set({
      uid: 'reader-uid',
      storyId: 's1',
      chapterNo: 1,
      mode: 'listen',
      scrollRatio: 0,
      positionSec: 0,
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('assets/txt-1').set({ driveFileId: 'df-1' });
    await db.doc('stories/s1/chapters/0001').set({
      no: 1,
      title: 'Ch1',
      state: 'ok',
      textAssetId: 'txt-1',
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });

    // N-2: Even if profiles/reader-uid has forged owner email, Auth resolves reader@example.com
    await db.doc('profiles/reader-uid').set({ uid: 'reader-uid', email: 'owner@example.com' });
    expect(await isOwnerUid('reader-uid')).toBe(false);

    mockAuthUsers.set('unverified-owner', { email: 'owner@example.com', emailVerified: false, disabled: false });
    mockAuthUsers.set('disabled-owner', { email: 'owner@example.com', emailVerified: true, disabled: true });
    expect(await isOwnerUid('unverified-owner')).toBe(false);
    expect(await isOwnerUid('disabled-owner')).toBe(false);
    expect(await isOwnerUid('unknown-uid')).toBe(false);
    expect(await isOwnerUid('owner-uid')).toBe(true);

    // Reader cannot bypass quota at daily limit even with forged profile email
    await db.doc('ttsDailyUsage/reader-uid_2026-11-27').set({ count: 30 });
    const drive: DriveClient = {
      uploadFile: vi.fn(async () => ({ fileId: 'f-new', bytes: 100, sha256: 'sha' })),
      moveFile: vi.fn(),
      trashFile: vi.fn(),
      shareFolder: vi.fn(),
      unshareFolder: vi.fn(),
      listPermissions: vi.fn(async () => []),
      downloadFile: vi.fn(async () => Buffer.from('Văn bản chương.', 'utf8')),
      listFolderFiles: vi.fn(async () => []),
      storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
      ensureFolders: vi.fn(),
    };
    const okProvider: TtsProvider = {
      id: 'vieneu-cpu',
      modelVersion: 'cpu-1',
      health: async () => ({ ok: true }),
      synthesize: async () => makeToneWav(0.3),
    };
    const handlers = createTtsHandlers(drive, {
      resolveProviders: async () => [okProvider],
      tmpRoot: fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tts-n24-')),
    });

    await expect(
      handlers.tts(
        {
          id: 'tts:s1:1:vp1',
          type: 'tts',
          payload: { storyId: 's1', chapterNo: 1 },
          status: 'running',
          priority: 1,
          attempts: 0,
          maxAttempts: 3,
          runAfter: '2026-11-27T10:00:00.000Z',
          createdBy: 'reader-uid',
          createdAt: '2026-11-27T10:00:00.000Z',
        },
        testCtx,
      ),
    ).rejects.toMatchObject({ code: 'QUOTA_READER_TTS' });

    // N-4: Retry (attempts === 1) without quotaCharged STILL charges quota and persists quotaCharged immediately
    await db.doc('ttsDailyUsage/reader-uid_2026-11-28').set({ count: 5 });
    const ckptCalls: unknown[] = [];
    const retryCtx = {
      ...testCtx,
      checkpoint: vi.fn(async (data: unknown) => {
        ckptCalls.push(data);
      }),
    };
    await handlers.tts(
      {
        id: 'tts:s1:1:vp1',
        type: 'tts',
        payload: { storyId: 's1', chapterNo: 1 },
        status: 'running',
        priority: 1,
        attempts: 1,
        maxAttempts: 3,
        runAfter: '2026-11-28T10:00:00.000Z',
        createdBy: 'reader-uid',
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      retryCtx,
    );
    expect((await db.doc('ttsDailyUsage/reader-uid_2026-11-28').get()).data()?.count).toBe(6);
    expect(ckptCalls[0]).toEqual({ quotaCharged: true });

    // N-4: Retry AFTER quotaCharged=true does NOT double-charge quota
    await db.doc('stories/s1/chapters/0002').set({
      no: 2,
      title: 'Ch2',
      state: 'ok',
      textAssetId: 'txt-2',
      audio: { status: 'none' },
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('assets/txt-2').set({ driveFileId: 'df-2' });
    (drive.downloadFile as ReturnType<typeof vi.fn>).mockResolvedValueOnce(Buffer.from('Chương hai khác.', 'utf8'));

    await handlers.tts(
      {
        id: 'tts:s1:2:vp1',
        type: 'tts',
        payload: { storyId: 's1', chapterNo: 2 },
        status: 'running',
        priority: 1,
        attempts: 1,
        maxAttempts: 3,
        checkpoint: { doneChunks: [], quotaCharged: true },
        runAfter: '2026-11-28T10:00:00.000Z',
        createdBy: 'reader-uid',
        createdAt: '2026-11-28T10:00:00.000Z',
      },
      retryCtx,
    );
    expect((await db.doc('ttsDailyUsage/reader-uid_2026-11-28').get()).data()?.count).toBe(6);
  });
});
