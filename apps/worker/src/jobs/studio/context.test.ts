import type { Arc, BibleEntry, Ledger, StudioChapter, StudioProject } from '@novelverse/shared';
import { describe, expect, it } from 'vitest';
import { applyLedgerPatchInMemory, LedgerVersionConflictError, commitLedgerDiff } from './applyLedgerDiff.js';
import { assembleWritingContext } from './context.js';
import { getAdminDb } from '../../data/firestore.js';

const baseProject: StudioProject = {
  id: 'p1',
  title: 'Test Novel',
  mode: 'original',
  genres: ['Tiên Hiệp'],
  targetChapters: 10,
  status: 'writing',
  language: 'vi',
  skillIds: [],
  imagePromptsEnabled: false,
  characterCards: [],
  createdAt: '2026-11-27T00:00:00.000Z',
  updatedAt: '2026-11-27T00:00:00.000Z',
};

const baseArc: Arc = {
  id: 'arc-01',
  no: 1,
  title: 'Arc 1',
  goal: 'Vào Thanh Vân Tông tìm bí mật Cổ Kiếm',
  ending: 'Đạt Luyện Khí tầng 3',
  startChapter: 1,
  endChapter: 5,
  status: 'approved',
  chapterOutlines: [{ no: 4, outline: 'Gặp trưởng lão bên Huyết Cốc' }],
};

describe('Studio context builder & ledger diff (T4.4)', () => {
  it('excludes pending/dropped bible entries, keeps hard_rule & alwaysInclude even when trimming over 40K tokens', () => {
    const bible: BibleEntry[] = [
      {
        id: 'hr-1',
        kind: 'hard_rule',
        title: 'Luật cứng: Cấm hồi sinh',
        body: 'Người chết không thể sống lại.',
        keys: [],
        alwaysInclude: true,
        version: 1,
        suggestionState: 'kept',
        updatedAt: '2026-11-27T00:00:00.000Z',
      },
      {
        id: 'pending-1',
        kind: 'world',
        title: 'Chờ duyệt',
        body: 'Không được đưa vào prompt',
        keys: ['Huyết Cốc'],
        alwaysInclude: true,
        version: 1,
        suggestionState: 'pending',
        updatedAt: '2026-11-27T00:00:00.000Z',
      },
      {
        id: 'dropped-1',
        kind: 'world',
        title: 'Đã bỏ',
        body: 'Không được đưa vào prompt',
        keys: ['Huyết Cốc'],
        alwaysInclude: false,
        version: 1,
        suggestionState: 'dropped',
        updatedAt: '2026-11-27T00:00:00.000Z',
      },
      {
        id: 'opt-1',
        kind: 'world',
        title: 'Huyết Cốc',
        body: 'X'.repeat(3000),
        keys: ['Huyết Cốc'],
        alwaysInclude: false,
        version: 1,
        suggestionState: 'edited',
        updatedAt: '2026-11-27T00:00:00.000Z',
      },
    ];

    const ledger: Ledger = {
      id: 'current',
      stale: false,
      version: 1,
      lastChapterNo: 3,
      characters: { main: { realm: 'Luyện Khí 2' } },
      world: {},
      updatedAt: '2026-11-27T00:00:00.000Z',
    };

    const priorChapters: StudioChapter[] = [1, 2, 3].map((no) => ({
      no,
      arcId: 'arc-01',
      title: `C${no}`,
      text: 'word '.repeat(50),
      textHash: 'h',
      wordCount: 50,
      summary: `Summary ${no} ` + 'A'.repeat(2500),
      status: 'checked',
      needsRecheck: false,
      version: 1,
      imagePrompts: [],
      illustrationAssetIds: [],
      updatedAt: '2026-11-27T00:00:00.000Z',
    }));

    const ctx = assembleWritingContext({
      project: baseProject,
      arc: baseArc,
      chapterNo: 4,
      bible,
      skills: [],
      ledger,
      priorChapters,
      budgetTokens: 2000,
    });

    expect(ctx.pinnedBible.map((b) => b.id)).toEqual(['hr-1']);
    expect(ctx.estimatedTokens).toBeLessThanOrEqual(2000);
    // Summaries & optional matched bible get trimmed before pinned hard_rule
    expect(ctx.recentSummaries.length).toBeLessThan(3);
  });

  it('rejects ledger diff paths outside /characters or /world (SEC-42) and enforces optimistic version lock', async () => {
    const ledger: Ledger = {
      id: 'current',
      stale: false,
      version: 1,
      lastChapterNo: 1,
      characters: {},
      world: {},
      updatedAt: '2026-11-27T00:00:00.000Z',
    };

    expect(() =>
      applyLedgerPatchInMemory(ledger, [{ op: 'replace', path: '/synopsis', value: 'hack' }], 2),
    ).toThrow(/Invalid ledger patch path/);

    expect(() =>
      applyLedgerPatchInMemory(ledger, [{ op: 'add', path: '/characters/__proto__/polluted', value: true }], 2),
    ).toThrow(/Unsafe ledger patch path/);

    const patched = applyLedgerPatchInMemory(
      ledger,
      [{ op: 'add', path: '/characters/linh', value: { alive: false } }],
      2,
    );
    expect(patched.version).toBe(2);
    expect(patched.characters).toEqual({ linh: { alive: false } });

    const db = getAdminDb();
    await db.doc('studioProjects/p-lock/ledgers/current').set(ledger);
    await expect(
      commitLedgerDiff('p-lock', 2, [{ op: 'add', path: '/world/sect', value: 'open' }], 99),
    ).rejects.toThrow(LedgerVersionConflictError);
    await db.doc('studioProjects/p-lock/ledgers/current').delete();
  });
});
