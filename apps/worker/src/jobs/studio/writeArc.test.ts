import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../../data/firestore.js';
import { createStudioReviewHandlers } from './review.js';
import { createStudioWriteHandlers } from './writeArc.js';

async function clearWriteFixtures() {
  const db = getAdminDb();
  const snap = await db.collection('studioProjects').get();
  for (const d of snap.docs) {
    for (const sub of ['bible', 'arcs', 'chapters', 'ledgers', 'ledgerDiffs', 'violations']) {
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

describe('studio write_arc, rewrite, canon_update & recheck (T4.5..T4.7)', () => {
  beforeEach(async () => {
    await clearWriteFixtures();
    const db = getAdminDb();
    await db.doc('studioProjects/pw').set({
      id: 'pw',
      title: 'Kiếm Tông',
      mode: 'original',
      genres: ['Tiên Hiệp'],
      targetChapters: 4,
      status: 'draft',
      language: 'vi',
      skillIds: [],
      imagePromptsEnabled: false,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('studioProjects/pw/bible/r1').set({
      id: 'r1',
      kind: 'hard_rule',
      title: 'Cấm hồi sinh',
      body: 'Người chết không sống lại',
      keys: [],
      alwaysInclude: true,
      version: 1,
      suggestionState: 'kept',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    await db.doc('studioProjects/pw/ledgers/current').set({
      id: 'current',
      stale: false,
      version: 0,
      lastChapterNo: 0,
      characters: {},
      world: {},
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
  });

  afterAll(async () => {
    await clearWriteFixtures();
  });

  it('rejects writing unapproved arc (AC-09.3) and stops on critical violation (AC-09.5)', async () => {
    const db = getAdminDb();
    await db.doc('studioProjects/pw/arcs/arc-01').set({
      id: 'arc-01',
      no: 1,
      title: 'Arc 1',
      goal: 'Vào môn',
      ending: 'Đoạt giải',
      startChapter: 1,
      endChapter: 2,
      status: 'planned',
      chapterOutlines: [],
    });

    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    const { studio_write_arc } = createStudioWriteHandlers({ generateFn: vi.fn() as never });
    await expect(
      studio_write_arc(
        { ...baseJob, id: 'w0', type: 'studio_write_arc', payload: { projectId: 'pw', arcId: 'arc-01' } },
        ctx,
      ),
    ).rejects.toThrow(/must be approved/);

    await db.doc('studioProjects/pw/arcs/arc-01').update({ status: 'approved' });

    const gen = vi
      .fn()
      // Chapter 1 write
      .mockResolvedValueOnce({
        data: { title: 'Chương 1', text: 'Nhân vật A sống lại bất chấp luật.' },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 20, costUsd: 0, latencyMs: 1 },
      })
      // Chapter 1 check -> critical violation
      .mockResolvedValueOnce({
        data: {
          violations: [
            {
              severity: 'critical',
              rule_title: 'Cấm hồi sinh',
              quote: 'sống lại',
              explanation: 'Vi phạm hard_rule',
              suggestion: 'Đổi thành ảo ảnh',
            },
          ],
          outline_deviation: { deviates: false, affects_arc_ending: false, explanation: '' },
          summary: 'Ch1 draft',
          ledger_diff: [{ op: 'add', path: '/characters/a', value: { alive: true } }],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 20, costUsd: 0, latencyMs: 1 },
      });

    const w2 = createStudioWriteHandlers({ generateFn: gen as never });
    const res = await w2.studio_write_arc(
      { ...baseJob, id: 'w1', type: 'studio_write_arc', payload: { projectId: 'pw', arcId: 'arc-01' } },
      ctx,
    );
    expect(res.status).toBe('needs_input');

    const arcSnap = await db.doc('studioProjects/pw/arcs/arc-01').get();
    expect(arcSnap.data()?.status).toBe('needs_review');
    // Chapter 2 must NOT have been written
    expect((await db.doc('studioProjects/pw/chapters/0002').get()).exists).toBe(false);
    // Ledger diff must NOT have been applied yet
    const ledger = (await db.doc('studioProjects/pw/ledgers/current').get()).data();
    expect(ledger?.version).toBe(0);

    // Now test rewrite (pendingRewrite) & canon_update (AC-09.6) & recheck
    const review = createStudioReviewHandlers({
      generateFn: vi
        .fn()
        .mockResolvedValueOnce({
          data: { text: 'Nhân vật A chỉ là ảo ảnh.', rationale: 'Bám luật cứng' },
          usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 10, costUsd: 0, latencyMs: 1 },
        })
        .mockResolvedValueOnce({
          data: {
            entry_patch: { title: 'Cấm hồi sinh', body: 'Chỉ hồi sinh được 1 lần duy nhất.' },
          },
          usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 10, costUsd: 0, latencyMs: 1 },
        })
        .mockResolvedValueOnce({
          data: {
            violations: [],
            outline_deviation: { deviates: false, affects_arc_ending: false, explanation: '' },
            summary: 'Ch1 clean',
            ledger_diff: [{ op: 'add', path: '/characters/a', value: { alive: false } }],
          },
          usage: { model: 'gemini-2.5-flash', inputTokens: 10, outputTokens: 10, costUsd: 0, latencyMs: 1 },
        }) as never,
    });

    await review.studio_rewrite(
      {
        ...baseJob,
        id: 'rw1',
        type: 'studio_rewrite',
        payload: {
          projectId: 'pw',
          chapterNo: 1,
          instructions: 'Sửa thành ảo ảnh',
          violationIds: ['v-0001-1'],
        },
      },
      ctx,
    );
    const ch1AfterRw = (await db.doc('studioProjects/pw/chapters/0001').get()).data();
    expect(ch1AfterRw?.pendingRewrite?.text).toBe('Nhân vật A chỉ là ảo ảnh.');
    expect(ch1AfterRw?.text).toContain('sống lại'); // original untouched until accepted

    await review.studio_canon_update(
      {
        ...baseJob,
        id: 'cu1',
        type: 'studio_canon_update',
        payload: { projectId: 'pw', violationId: 'v-0001-1' },
      },
      ctx,
    );
    // M-4: studio_canon_update proposes patch without directly mutating bible or violation status
    const bibleBeforeApprove = (await db.doc('studioProjects/pw/bible/r1').get()).data();
    expect(bibleBeforeApprove?.version).toBe(1);
    const violWithPatch = (await db.doc('studioProjects/pw/violations/v-0001-1').get()).data();
    expect(violWithPatch?.status).toBe('open');
    expect(violWithPatch?.pendingCanonPatch?.title).toBe('Cấm hồi sinh');

    // Resolve violation as Owner would, then test resuming arc without overwriting Ch1 (M-3)
    await db.doc('studioProjects/pw/violations/v-0001-1').update({ status: 'accepted_canon' });
    await review.studio_recheck(
      { ...baseJob, id: 'rc1', type: 'studio_recheck', payload: { projectId: 'pw', from: 1, to: 1 } },
      ctx,
    );
    expect((await db.doc('studioProjects/pw/chapters/0001').get()).data()?.needsRecheck).toBe(false);
    expect((await db.doc('studioProjects/pw/ledgers/current').get()).data()?.version).toBe(1);

    // M-3: Resume needs_review arc writes only chapter 2 and marks arc done
    const genCh2 = vi
      .fn()
      .mockResolvedValueOnce({
        data: { title: 'Chương 2', text: 'Nội dung chương 2 sạch sẽ.' },
        usage: { model: 'gemini-2.5-flash', inputTokens: 5, outputTokens: 5, costUsd: 0, latencyMs: 1 },
      })
      .mockResolvedValueOnce({
        data: {
          violations: [],
          outline_deviation: { deviates: false, affects_arc_ending: false, explanation: '' },
          summary: 'Ch2 clean',
          ledger_diff: [],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 5, outputTokens: 5, costUsd: 0, latencyMs: 1 },
      });
    const w3 = createStudioWriteHandlers({ generateFn: genCh2 as never });
    const resumed = await w3.studio_write_arc(
      { ...baseJob, id: 'w1-resume', type: 'studio_write_arc', payload: { projectId: 'pw', arcId: 'arc-01' } },
      ctx,
    );
    expect(resumed.status).toBe('done');
    expect(genCh2).toHaveBeenCalledTimes(2); // did NOT rewrite chapter 1
    expect((await db.doc('studioProjects/pw/chapters/0002').get()).data()?.status).toBe('checked');
    expect((await db.doc('studioProjects/pw/arcs/arc-01').get()).data()?.status).toBe('done');
  });

  it('throws ChapterVersionConflictError when expectedVersion is stale (M-5)', async () => {
    const { writeStudioChapterTx, ChapterVersionConflictError } = await import('./writeArc.js');
    const db = getAdminDb();
    const chRef = db.doc('studioProjects/pw/chapters/0005');
    await chRef.set({
      no: 5,
      arcId: 'arc-01',
      title: 'Chương 5',
      text: 'Bản v2',
      textHash: 'h2',
      wordCount: 2,
      status: 'checked',
      needsRecheck: false,
      version: 2,
      imagePrompts: [],
      illustrationAssetIds: [],
      updatedAt: '2026-11-27T00:00:00.000Z',
    });

    await expect(
      writeStudioChapterTx(chRef, 5, 1, { text: 'Ghi đè cũ' }),
    ).rejects.toBeInstanceOf(ChapterVersionConflictError);

    const nextVersion = await writeStudioChapterTx(chRef, 5, 2, { text: 'Bản v3' });
    expect(nextVersion).toBe(3);
    expect((await chRef.get()).data()?.version).toBe(3);
  });
});
