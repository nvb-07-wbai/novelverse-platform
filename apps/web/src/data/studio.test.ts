import { describe, expect, it, vi } from 'vitest';
import { StudioChapterSchema, ViolationSchema } from '@novelverse/shared';

const fsMocks = vi.hoisted(() => {
  const DELETE_SENTINEL = { __sentinel: 'deleteField' };
  const store = new Map<string, Record<string, unknown>>();
  return {
    DELETE_SENTINEL,
    store,
    applyPatch(path: string, patch: Record<string, unknown>) {
      const cur = { ...(store.get(path) ?? {}) };
      for (const [k, v] of Object.entries(patch)) {
        if (v === DELETE_SENTINEL) {
          delete cur[k];
        } else {
          cur[k] = v;
        }
      }
      store.set(path, cur);
    },
  };
});

vi.mock('./firebase.js', () => ({
  getFirestoreDb: () => ({}),
}));

vi.mock('firebase/firestore', () => ({
  collection: (_db: unknown, path: string) => ({ path }),
  doc: (_db: unknown, path: string) => ({ path }),
  query: (ref: unknown) => ref,
  orderBy: () => ({}),
  deleteField: () => fsMocks.DELETE_SENTINEL,
  deleteDoc: vi.fn(async () => undefined),
  setDoc: vi.fn(async (ref: { path: string }, data: Record<string, unknown>) => {
    fsMocks.store.set(ref.path, data);
  }),
  getDoc: vi.fn(async (ref: { path: string }) => {
    const data = fsMocks.store.get(ref.path);
    return { exists: () => Boolean(data), data: () => data };
  }),
  getDocs: vi.fn(async (col: { path: string }) => {
    const prefix = `${col.path}/`;
    const docs = [...fsMocks.store.entries()]
      .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
      .map(([k, v]) => ({ id: k.slice(prefix.length), data: () => v }));
    return { docs };
  }),
  updateDoc: vi.fn(async (ref: { path: string }, patch: Record<string, unknown>) => {
    fsMocks.applyPatch(ref.path, patch);
  }),
  runTransaction: vi.fn(async (_db: unknown, fn: (tx: unknown) => Promise<void>) => {
    await fn({
      get: async (ref: { path: string }) => {
        const data = fsMocks.store.get(ref.path);
        return { exists: () => Boolean(data), data: () => data };
      },
      update: (ref: { path: string }, patch: Record<string, unknown>) => {
        fsMocks.applyPatch(ref.path, patch);
      },
    });
  }),
  writeBatch: () => {
    const ops: (() => void)[] = [];
    return {
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        ops.push(() => fsMocks.store.set(ref.path, data));
      },
      update: (ref: { path: string }, patch: Record<string, unknown>) => {
        ops.push(() => fsMocks.applyPatch(ref.path, patch));
      },
      commit: async () => {
        for (const op of ops) op();
      },
    };
  },
}));

describe('web studio data layer N-1 deleteField & reloadability', () => {
  it('keeps chapters and violations parseable after dismiss, canon approve/reject, and rewrite accept/cancel', async () => {
    const {
      acceptPendingRewrite,
      approvePendingCanonPatch,
      cancelPendingRewrite,
      dismissViolation,
      listStudioChapters,
      listViolations,
      rejectPendingCanonPatch,
    } = await import('./studio.js');

    fsMocks.store.clear();
    fsMocks.store.set('studioProjects/p1/arcs/arc-01', {
      id: 'arc-01',
      no: 1,
      title: 'Arc 1',
      goal: 'G',
      ending: 'E',
      startChapter: 1,
      endChapter: 2,
      status: 'needs_review',
      chapterOutlines: [],
    });
    fsMocks.store.set('studioProjects/p1/chapters/0001', {
      no: 1,
      arcId: 'arc-01',
      title: 'C1',
      text: 'Old 1',
      textHash: 'h1',
      wordCount: 2,
      version: 1,
      status: 'needs_review',
      needsRecheck: true,
      pendingRewrite: {
        text: 'Fixed 1',
        rationale: 'Clean',
        violationIds: ['v1'],
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      imagePrompts: [],
      illustrationAssetIds: [],
      updatedAt: '2026-11-28T00:00:00.000Z',
    });
    fsMocks.store.set('studioProjects/p1/chapters/0002', {
      no: 2,
      arcId: 'arc-01',
      title: 'C2',
      text: 'Old 2',
      textHash: 'h2',
      wordCount: 2,
      version: 1,
      status: 'needs_review',
      needsRecheck: true,
      pendingRewrite: {
        text: 'Discard me',
        rationale: 'R',
        violationIds: [],
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      imagePrompts: [],
      illustrationAssetIds: [],
      updatedAt: '2026-11-28T00:00:00.000Z',
    });
    fsMocks.store.set('studioProjects/p1/violations/v1', {
      id: 'v1',
      chapterNo: 1,
      severity: 'critical',
      ruleTitle: 'Rule 1',
      explanation: 'Exp',
      suggestion: 'Sug',
      status: 'open',
      pendingCanonPatch: {
        entryId: 'e1',
        isNew: true,
        kind: 'world',
        title: 'Lore',
        body: 'Updated lore',
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      createdAt: '2026-11-28T00:00:00.000Z',
    });
    fsMocks.store.set('studioProjects/p1/violations/v2', {
      id: 'v2',
      chapterNo: 2,
      severity: 'critical',
      ruleTitle: 'Rule 2',
      explanation: 'Exp',
      suggestion: 'Sug',
      status: 'open',
      pendingCanonPatch: {
        entryId: 'e2',
        isNew: true,
        kind: 'world',
        title: 'Lore 2',
        body: 'Reject me',
        createdAt: '2026-11-28T00:00:00.000Z',
      },
      createdAt: '2026-11-28T00:00:00.000Z',
    });

    const vBefore = await listViolations('p1');
    await approvePendingCanonPatch('p1', vBefore[0]!);
    await rejectPendingCanonPatch('p1', 'v2');
    await dismissViolation('p1', 'v2', 2);

    const chBefore = await listStudioChapters('p1');
    await acceptPendingRewrite('p1', chBefore[0]!);
    await cancelPendingRewrite('p1', 2);

    const violationsAfter = await listViolations('p1');
    const chaptersAfter = await listStudioChapters('p1');
    expect(violationsAfter).toHaveLength(2);
    expect(chaptersAfter).toHaveLength(2);
    for (const v of violationsAfter) {
      expect(ViolationSchema.parse(v).pendingCanonPatch).toBeUndefined();
    }
    for (const ch of chaptersAfter) {
      expect(StudioChapterSchema.parse(ch).pendingRewrite).toBeUndefined();
    }
    expect(fsMocks.store.get('studioProjects/p1/arcs/arc-01')?.status).toBe('approved');
  });
});
