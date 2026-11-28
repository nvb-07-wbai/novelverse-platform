import { beforeEach, describe, expect, it, vi } from 'vitest';
import { decideEnqueueAction, decideResumeOrEnqueueAction, enqueue, enqueueOrResume } from './jobs.js';

const fsMocks = vi.hoisted(() => {
  const store = new Map<string, Record<string, unknown>>();
  const txCalls: Array<{ op: 'set' | 'update'; path: string; keys: string[] }> = [];
  return { store, txCalls };
});

vi.mock('./firebase.js', () => ({
  getFirestoreDb: () => ({}),
  getFirebaseAuth: () => ({ currentUser: { uid: 'owner-uid' } }),
}));

vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: (_db: unknown, col: string, id: string) => ({ path: `${col}/${id}` }),
  limit: vi.fn(),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  where: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  runTransaction: vi.fn(async (_db: unknown, fn: (tx: unknown) => Promise<unknown>) => {
    const tx = {
      get: async (ref: { path: string }) => {
        const data = fsMocks.store.get(ref.path);
        return { exists: () => Boolean(data), data: () => data };
      },
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        fsMocks.txCalls.push({ op: 'set', path: ref.path, keys: Object.keys(data).sort() });
        fsMocks.store.set(ref.path, data);
      },
      update: (ref: { path: string }, patch: Record<string, unknown>) => {
        fsMocks.txCalls.push({ op: 'update', path: ref.path, keys: Object.keys(patch).sort() });
        const cur = fsMocks.store.get(ref.path) ?? {};
        fsMocks.store.set(ref.path, { ...cur, ...patch });
      },
    };
    return fn(tx);
  }),
}));

describe('web jobs enqueue & fixed-ID requeue logic (T1.5, N-3, F-1)', () => {
  beforeEach(() => {
    fsMocks.store.clear();
    fsMocks.txCalls.length = 0;
  });

  it('returns exists when deterministic job is already active', () => {
    expect(decideEnqueueAction({ exists: true, status: 'queued' }, true)).toBe('exists');
    expect(decideEnqueueAction({ exists: true, status: 'running' }, true)).toBe('exists');
    expect(decideEnqueueAction({ exists: true, status: 'done' }, true)).toBe('overwrite');
    expect(decideEnqueueAction({ exists: true, status: 'done' }, false)).toBe('exists');
    expect(decideEnqueueAction({ exists: false }, false)).toBe('create');
  });

  it('resumes needs_input or paused_quota deterministic jobs instead of duplicating (N-3)', () => {
    expect(decideResumeOrEnqueueAction({ exists: false })).toBe('create');
    expect(decideResumeOrEnqueueAction({ exists: true, status: 'needs_input' })).toBe('resume');
    expect(decideResumeOrEnqueueAction({ exists: true, status: 'paused_quota' })).toBe('resume');
    expect(decideResumeOrEnqueueAction({ exists: true, status: 'queued' })).toBe('already_active');
    expect(decideResumeOrEnqueueAction({ exists: true, status: 'running' })).toBe('already_active');
    expect(decideResumeOrEnqueueAction({ exists: true, status: 'done' })).toBe('create');
    expect(decideResumeOrEnqueueAction({ exists: true, status: 'failed' })).toBe('create');
  });

  it('supports share -> unshare -> share again via tx.update without touching non-updatable keys (F-1)', async () => {
    const shareId = 'share_library:reader@example.com';
    const unshareId = 'unshare_library:reader@example.com';

    expect(await enqueue('share_library', { email: 'reader@example.com' }, { id: shareId })).toBe('created');
    expect(fsMocks.txCalls.at(-1)).toMatchObject({ op: 'set', path: `jobs/${shareId}` });

    // Simulate worker completion with extra fields
    fsMocks.store.set(`jobs/${shareId}`, {
      ...fsMocks.store.get(`jobs/${shareId}`),
      status: 'done',
      attempts: 1,
      finishedAt: '2026-11-28T01:00:00.000Z',
      result: { ok: true },
    });

    expect(await enqueue('unshare_library', { email: 'reader@example.com' }, { id: unshareId })).toBe('created');
    expect(await enqueue('share_library', { email: 'reader@example.com' }, { id: shareId })).toBe('created');
    expect(fsMocks.txCalls.at(-1)).toEqual({
      op: 'update',
      path: `jobs/${shareId}`,
      keys: ['attempts', 'payload', 'runAfter', 'status'],
    });
    expect(fsMocks.store.get(`jobs/${shareId}`)?.status).toBe('queued');
    expect(fsMocks.store.get(`jobs/${shareId}`)?.attempts).toBe(0);
  });

  it('requeues failed/cancelled deterministic Arc & TTS jobs via tx.update and leaves queued/running untouched (F-1)', async () => {
    const arcJobId = 'studio_write_arc:p1:arc-01';
    fsMocks.store.set(`jobs/${arcJobId}`, {
      type: 'studio_write_arc',
      payload: { projectId: 'p1', arcId: 'arc-01' },
      status: 'failed',
      attempts: 3,
      createdBy: 'owner-uid',
      createdAt: '2026-11-27T00:00:00.000Z',
      error: { code: 'TRANSIENT', message: 'boom' },
    });
    expect(
      await enqueueOrResume('studio_write_arc', { projectId: 'p1', arcId: 'arc-01' }, { id: arcJobId, isOwner: true }),
    ).toBe('created');
    expect(fsMocks.txCalls.at(-1)).toEqual({
      op: 'update',
      path: `jobs/${arcJobId}`,
      keys: ['attempts', 'payload', 'runAfter', 'status'],
    });

    // Running job is NOT duplicated or reset
    fsMocks.store.set(`jobs/${arcJobId}`, { ...fsMocks.store.get(`jobs/${arcJobId}`), status: 'running' });
    const countBefore = fsMocks.txCalls.length;
    expect(
      await enqueueOrResume('studio_write_arc', { projectId: 'p1', arcId: 'arc-01' }, { id: arcJobId, isOwner: true }),
    ).toBe('already_active');
    expect(fsMocks.txCalls.length).toBe(countBefore);

    // Owner retrying failed TTS job updates only allowed fields; queued TTS is deduplicated
    const ttsId = 'tts:s1:3:vp1';
    fsMocks.store.set(`jobs/${ttsId}`, {
      type: 'tts',
      payload: { storyId: 's1', chapterNo: 3 },
      status: 'failed',
      attempts: 3,
      createdBy: 'owner-uid',
      createdAt: '2026-11-27T00:00:00.000Z',
    });
    expect(await enqueue('tts', { storyId: 's1', chapterNo: 3 }, { id: ttsId, isOwner: true })).toBe('created');
    expect(fsMocks.txCalls.at(-1)).toEqual({
      op: 'update',
      path: `jobs/${ttsId}`,
      keys: ['attempts', 'payload', 'runAfter', 'status'],
    });
    expect(await enqueue('tts', { storyId: 's1', chapterNo: 3 }, { id: ttsId, isOwner: true })).toBe('exists');
  });
});
