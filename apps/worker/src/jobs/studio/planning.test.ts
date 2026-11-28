import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../../data/firestore.js';
import { createStudioPlanningHandlers } from './planning.js';

async function clearStudioFixtures() {
  const db = getAdminDb();
  const snap = await db.collection('studioProjects').get();
  for (const d of snap.docs) {
    for (const sub of ['research', 'bible', 'arcs', 'chapters']) {
      const s = await d.ref.collection(sub).get();
      for (const c of s.docs) await c.ref.delete();
    }
    await d.ref.delete();
  }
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

describe('studio planning handlers (T4.2..T4.3)', () => {
  beforeEach(async () => {
    await clearStudioFixtures();
    await getAdminDb().doc('studioProjects/p1').set({
      id: 'p1',
      title: 'Huyễn Kiếm Lục',
      mode: 'original',
      genres: ['Tiên Hiệp'],
      targetChapters: 12,
      status: 'draft',
      language: 'vi',
      skillIds: [],
      imagePromptsEnabled: false,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
  });

  afterAll(async () => {
    await clearStudioFixtures();
  });

  it('runs research -> draft_bible (pending) -> synopsis -> non-overlapping arcs -> arc outline', async () => {
    const generateFn = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          common_tropes: ['Luyện khí -> Trúc cơ'],
          overused_tropes: ['Rơi vực nhặt bí kíp'],
          power_systems: [{ name: 'Cổ Kiếm', tiers: ['Sơ', 'Trung', 'Hậu'] }],
          opening_patterns: ['Khởi đầu tông môn'],
          pacing_notes: 'Nhịp vừa',
          risks: ['Tránh buff quá đà'],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 20, costUsd: 0, latencyMs: 5 },
      })
      .mockResolvedValueOnce({
        data: {
          entries: [
            {
              kind: 'hard_rule',
              title: 'Không hồi sinh người chết',
              body: 'Sinh tử bất dịch',
              keys: ['hồi sinh'],
              always_include: true,
            },
          ],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 20, costUsd: 0, latencyMs: 5 },
      })
      .mockResolvedValueOnce({
        data: { options: ['Hướng 1', 'Hướng 2', 'Hướng 3'] },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 20, costUsd: 0, latencyMs: 5 },
      })
      .mockResolvedValueOnce({
        data: {
          arcs: [
            { title: 'Arc 1', goal: 'Nhập môn', ending: 'Đạt Luyện Khí', chapters_estimate: 5 },
            { title: 'Arc 2', goal: 'Thí luyện', ending: 'Trúc Cơ', chapters_estimate: 7 },
          ],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 20, costUsd: 0, latencyMs: 5 },
      })
      .mockResolvedValueOnce({
        data: {
          chapters: [
            { no: 1, outline: 'Mở màn' },
            { no: 2, outline: 'Nhận kiếm' },
          ],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 20, costUsd: 0, latencyMs: 5 },
      });

    const handlers = createStudioPlanningHandlers({ generateFn: generateFn as never });

    await handlers.studio_research(
      { ...baseJob, id: 'res-1', type: 'studio_research', payload: { projectId: 'p1', useWeb: false } },
      ctx,
    );
    await handlers.studio_draft_bible(
      { ...baseJob, id: 'db-1', type: 'studio_draft_bible', payload: { projectId: 'p1', researchId: 'res-1' } },
      ctx,
    );

    const db = getAdminDb();
    const entries = await db.collection('studioProjects/p1/bible').get();
    expect(entries.docs[0]?.data().suggestionState).toBe('pending');
    expect(entries.docs[0]?.data().alwaysInclude).toBe(true);

    await handlers.studio_synopsis(
      { ...baseJob, id: 'syn-1', type: 'studio_synopsis', payload: { projectId: 'p1' } },
      ctx,
    );
    const projSnap = await db.doc('studioProjects/p1').get();
    expect(projSnap.data()?.synopsisOptions).toHaveLength(3);

    await handlers.studio_outline(
      { ...baseJob, id: 'out-1', type: 'studio_outline', payload: { projectId: 'p1', scope: 'story' } },
      ctx,
    );
    const arc1 = (await db.doc('studioProjects/p1/arcs/arc-01').get()).data();
    const arc2 = (await db.doc('studioProjects/p1/arcs/arc-02').get()).data();
    expect(arc1?.startChapter).toBe(1);
    expect(arc1?.endChapter).toBe(5);
    expect(arc2?.startChapter).toBe(6);
    expect(arc2?.endChapter).toBe(12);

    await handlers.studio_outline(
      {
        ...baseJob,
        id: 'out-2',
        type: 'studio_outline',
        payload: { projectId: 'p1', scope: 'arc', arcId: 'arc-01' },
      },
      ctx,
    );
    const arc1Updated = (await db.doc('studioProjects/p1/arcs/arc-01').get()).data();
    expect(arc1Updated?.chapterOutlines).toHaveLength(2);
    expect((await db.doc('studioProjects/p1/chapters/0001').get()).exists).toBe(true);
  });
});
