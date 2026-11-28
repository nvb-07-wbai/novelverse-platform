import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../data/firestore.js';
import { clearJobsForTests, createJobDoc, getJobDoc } from '../data/jobs.js';
import { resolveLogsDir } from '../log.js';
import { clearHandlersForTests, JobError, registerHandler } from './handlers.js';
import { processNextJob, reclaimExpiredLeases } from './queue.js';

const authMocks = vi.hoisted(() => ({
  getUserImpl: null as null | ((uid: string) => Promise<{ uid: string; email?: string; emailVerified: boolean; disabled: boolean }>),
}));

vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    getUser: async (uid: string) => {
      if (authMocks.getUserImpl) return authMocks.getUserImpl(uid);
      if (uid === 'owner-uid') {
        return { uid, email: 'owner@example.com', emailVerified: true, disabled: false };
      }
      if (uid === 'reader-uid') {
        return { uid, email: 'reader@example.com', emailVerified: true, disabled: false };
      }
      throw Object.assign(new Error('No user record'), { code: 'auth/user-not-found' });
    },
  }),
}));

const nullLogDest = { write: () => undefined };

describe('worker queue runner (T1.4)', () => {
  const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

  beforeAll(() => {
    if (!hasEmulator) {
      throw new Error('FIRESTORE_EMULATOR_HOST is required to run worker queue tests');
    }
  });

    beforeEach(async () => {
    authMocks.getUserImpl = null;
    clearHandlersForTests();
    await clearJobsForTests();
    const db = getAdminDb();
    await db.doc('members/owner@example.com').set({
      email: 'owner@example.com',
      role: 'owner',
      status: 'active',
      driveShared: true,
      invitedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('profiles/owner-uid').set({
      uid: 'owner-uid',
      email: 'owner@example.com',
    });
  });

  afterAll(async () => {
    await clearJobsForTests();
    await getAdminDb().doc('profiles/owner-uid').delete().catch(() => undefined);
  });

  it('claims lowest priority job first and skips future runAfter', async () => {
    const nowMs = 1_000_000;
    await createJobDoc({
      id: 'j-low',
      type: 'rebuild_catalog',
      payload: {},
      priority: 10,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });
    await createJobDoc({
      id: 'j-future',
      type: 'rebuild_catalog',
      payload: {},
      priority: 0,
      runAfter: new Date(nowMs + 60_000).toISOString(),
      createdBy: 'owner-uid',
    });
    await createJobDoc({
      id: 'j-high',
      type: 'rebuild_catalog',
      payload: {},
      priority: 1,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });

    const ran: string[] = [];
    registerHandler('rebuild_catalog', async (job, ctx) => {
      ran.push(job.id);
      ctx.log.info('working');
      return { status: 'done' };
    });

    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    expect(ran).toEqual(['j-high']);
    expect((await getJobDoc('j-high'))?.status).toBe('done');
    expect((await getJobDoc('j-future'))?.status).toBe('queued');
  });

  it('allows only one worker to claim when racing concurrently', async () => {
    const nowMs = 1_000_000;
    await createJobDoc({
      id: 'j-race',
      type: 'rebuild_catalog',
      payload: {},
      priority: 1,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });

    const runs: string[] = [];
    registerHandler('rebuild_catalog', async (job) => {
      runs.push(job.id);
      return { status: 'done' };
    });

    await Promise.all([
      processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest }),
      processNextJob('w2', { now: () => nowMs, logDestination: nullLogDest }),
    ]);

    expect(runs).toEqual(['j-race']);
  });

  it('paginates queued jobs without starving behind 20+ ineligible jobs (M-9, C-2, m-1)', async () => {
    expect(resolveLogsDir().replace(/\\/g, '/')).toMatch(/NovelVerse\/logs$/);

    const nowMs = 1_000_000;
    for (let i = 0; i < 22; i += 1) {
      await createJobDoc({
        id: `j-wait-${i}`,
        type: 'rebuild_catalog',
        payload: {},
        priority: 0,
        runAfter: new Date(nowMs + 60_000).toISOString(),
        createdBy: 'owner-uid',
      });
    }
    await createJobDoc({
      id: 'j-eligible-tail',
      type: 'rebuild_catalog',
      payload: {},
      priority: 5,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });

    const ran: string[] = [];
    registerHandler('rebuild_catalog', async (job) => {
      ran.push(job.id);
      return { status: 'done' };
    });

    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    expect(ran).toEqual(['j-eligible-tail']);
    expect((await getJobDoc('j-eligible-tail'))?.status).toBe('done');
  });

  it('retries TRANSIENT with 1 min backoff and fails permanent errors immediately', async () => {
    const nowMs = 1_000_000;
    await createJobDoc({
      id: 'j-transient',
      type: 'rebuild_catalog',
      payload: {},
      priority: 1,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });
    await createJobDoc({
      id: 'j-perm',
      type: 'check_update',
      payload: { storyId: 's1' },
      priority: 2,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });

    registerHandler('rebuild_catalog', async () => {
      throw new JobError('TRANSIENT', 'network glitch');
    });
    registerHandler('check_update', async () => {
      throw new JobError('SOURCE_BLOCKED', '403');
    });

    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    const tJob = await getJobDoc('j-transient');
    expect(tJob?.status).toBe('queued');
    expect(tJob?.attempts).toBe(1);
    expect(tJob?.runAfter).toBe(new Date(nowMs + 60_000).toISOString());

    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    const pJob = await getJobDoc('j-perm');
    expect(pJob?.status).toBe('failed');
    expect(pJob?.error?.code).toBe('SOURCE_BLOCKED');
  });

  it('reclaims expired leases, detects cancellation, and fails invalid payload', async () => {
    const nowMs = 1_000_000;
    const db = getAdminDb();
    await db.doc('jobs/j-stale').set({
      id: 'j-stale',
      type: 'rebuild_catalog',
      payload: {},
      status: 'running',
      priority: 1,
      attempts: 0,
      maxAttempts: 3,
      runAfter: new Date(nowMs - 1000).toISOString(),
      leaseUntil: new Date(nowMs - 500).toISOString(),
      workerId: 'dead-worker',
      createdBy: 'owner-uid',
      createdAt: new Date(nowMs - 2000).toISOString(),
    });

    const reclaimed = await reclaimExpiredLeases(nowMs);
    expect(reclaimed).toBe(1);
    expect((await getJobDoc('j-stale'))?.status).toBe('queued');
    await db.doc('jobs/j-stale').delete();

    await createJobDoc({
      id: 'j-bad',
      type: 'check_update',
      payload: {},
      priority: 1,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });
    registerHandler('check_update', async () => ({ status: 'done' }));
    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    expect((await getJobDoc('j-bad'))?.error?.code).toBe('INVALID_PAYLOAD');

    await createJobDoc({
      id: 'j-cancel',
      type: 'rebuild_catalog',
      payload: {},
      priority: 1,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });
    let cancelledInside = false;
    registerHandler('rebuild_catalog', async (job, ctx) => {
      await db.doc(`jobs/${job.id}`).update({ status: 'cancelled' });
      cancelledInside = await ctx.isCancelled();
      return { status: 'done' };
    });
    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    expect(cancelledInside).toBe(true);
    expect((await getJobDoc('j-cancel'))?.status).toBe('cancelled');
  });

  it('includes jobId on every log entry written by a handler (AC-11.5)', async () => {
    const nowMs = 1_000_000;
    await createJobDoc({
      id: 'j-log-1',
      type: 'rebuild_catalog',
      payload: {},
      priority: 1,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });

    const lines: string[] = [];
    registerHandler('rebuild_catalog', async (_job, ctx) => {
      ctx.log.info('step completed');
      return { status: 'done' };
    });

    await processNextJob('w1', {
      now: () => nowMs,
      logDestination: { write: (chunk: string) => { lines.push(chunk); } },
    });

    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      const parsed = JSON.parse(line) as { jobId?: string };
      expect(parsed.jobId).toBe('j-log-1');
    }
  });

  it('clears stale execution fields on requeued fixed-ID jobs while keeping checkpoint on paused_quota resume (F-1)', async () => {
    const db = getAdminDb();
    const nowMs = 2_000_000;

    // 1. Failed fixed-ID job requeued via web tx.update({ status: 'queued', attempts: 0, runAfter })
    await db.doc('jobs/studio_write_arc:p1:arc-01').set({
      id: 'studio_write_arc:p1:arc-01',
      type: 'studio_write_arc',
      payload: { projectId: 'p1', arcId: 'arc-01' },
      status: 'queued',
      priority: 1,
      attempts: 0,
      maxAttempts: 3,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
      createdAt: new Date(nowMs - 50_000).toISOString(),
      startedAt: new Date(nowMs - 40_000).toISOString(),
      finishedAt: new Date(nowMs - 30_000).toISOString(),
      error: { code: 'TRANSIENT', message: 'Old failure' },
      checkpoint: { doneUpTo: 2 },
      result: { stale: true },
      progress: { done: 2, total: 5 },
    });

    let seenCheckpoint: unknown = 'unset';
    registerHandler('studio_write_arc', async (job) => {
      seenCheckpoint = job.checkpoint;
      return { status: 'done', result: { arc: 'done' } };
    });

    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    expect(seenCheckpoint).toBeUndefined();
    const freshAfter = await getJobDoc('studio_write_arc:p1:arc-01');
    expect(freshAfter?.status).toBe('done');
    expect(freshAfter?.error).toBeUndefined();
    expect(freshAfter?.checkpoint).toBeUndefined();
    expect(freshAfter?.progress).toBeUndefined();
    expect(freshAfter?.result).toEqual({ arc: 'done' });
    expect(freshAfter?.startedAt).toBe(new Date(nowMs).toISOString());

    // 2. Paused_quota job resumed WITHOUT resetting finishedAt -> checkpoint MUST be preserved
    await db.doc('jobs/translate-resume').set({
      id: 'translate-resume',
      type: 'translate',
      payload: { storyId: 's1', from: 1, to: 5, engine: 'gemini', retranslate: false },
      status: 'queued',
      priority: 1,
      attempts: 0,
      maxAttempts: 3,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
      createdAt: new Date(nowMs - 50_000).toISOString(),
      startedAt: new Date(nowMs - 40_000).toISOString(),
      leaseUntil: null,
      error: { code: 'QUOTA_GEMINI', message: 'Daily budget exhausted' },
      checkpoint: { lastDone: 3 },
    });

    let resumedCkpt: unknown;
    registerHandler('translate', async (job) => {
      resumedCkpt = job.checkpoint;
      return { status: 'done' };
    });
    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });
    expect(resumedCkpt).toEqual({ lastDone: 3 });
  });

  it('retries Owner job as TRANSIENT instead of permanent FORBIDDEN when Firebase Auth fails temporarily (F-2)', async () => {
    const nowMs = 3_000_000;
    await createJobDoc({
      id: 'j-auth-outage',
      type: 'rebuild_catalog',
      payload: {},
      priority: 1,
      runAfter: new Date(nowMs).toISOString(),
      createdBy: 'owner-uid',
    });

    authMocks.getUserImpl = async () => {
      throw Object.assign(new Error('connect ECONNRESET'), { code: 'app/network-error' });
    };

    registerHandler('rebuild_catalog', async () => ({ status: 'done' }));
    await processNextJob('w1', { now: () => nowMs, logDestination: nullLogDest });

    const jobAfter = await getJobDoc('j-auth-outage');
    expect(jobAfter?.status).toBe('queued');
    expect(jobAfter?.attempts).toBe(1);
    expect(jobAfter?.error?.code).toBe('TRANSIENT');
    expect(jobAfter?.runAfter).toBe(new Date(nowMs + 60_000).toISOString());
  });
});
