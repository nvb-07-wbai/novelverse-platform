import {
  ArcSchema,
  BibleEntrySchema,
  LedgerSchema,
  SkillSchema,
  StudioChapterSchema,
  StudioProjectSchema,
  type Arc,
  type BibleEntry,
  type Ledger,
  type Skill,
  type StudioChapter,
  type StudioProject,
} from '@novelverse/shared';
import { getAdminDb } from '../../data/firestore.js';

export const CONTEXT_BUDGET_TOKENS = 40_000;

export interface WritingContext {
  project: StudioProject;
  arc: Arc;
  chapterNo: number;
  chapterOutline: string;
  pinnedBible: BibleEntry[];
  matchedBible: BibleEntry[];
  skills: Skill[];
  ledger: Ledger;
  recentSummaries: { no: number; summary: string }[];
  prevTail: string;
  estimatedTokens: number;
}

export function estimateTokens(value: unknown): number {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return Math.ceil(text.length / 3);
}

function lastWords(text: string, maxWords = 600): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(-maxWords).join(' ');
}

export function assembleWritingContext(params: {
  project: StudioProject;
  arc: Arc;
  chapterNo: number;
  bible: BibleEntry[];
  skills: Skill[];
  ledger: Ledger;
  priorChapters: StudioChapter[];
  budgetTokens?: number;
}): WritingContext {
  const budget = params.budgetTokens ?? CONTEXT_BUDGET_TOKENS;
  const outlineItem = params.arc.chapterOutlines.find((c) => c.no === params.chapterNo);
  const chapterOutline = outlineItem?.outline ?? `Tiếp tục mạch truyện chương ${params.chapterNo}`;

  const activeBible = params.bible.filter(
    (b) => b.suggestionState === 'kept' || b.suggestionState === 'edited',
  );
  const pinnedBible = activeBible.filter((b) => b.kind === 'hard_rule' || b.alwaysInclude);
  const optionalBible = activeBible.filter((b) => b.kind !== 'hard_rule' && !b.alwaysInclude);

  const matchTarget = `${params.arc.goal} ${chapterOutline}`.toLowerCase();
  const matchedBible = optionalBible.filter((b) =>
    b.keys.some((k) => k.trim() && matchTarget.includes(k.trim().toLowerCase())),
  );

  const sortedPrior = [...params.priorChapters]
    .filter((c) => c.no < params.chapterNo && c.no >= params.arc.startChapter)
    .sort((a, b) => a.no - b.no);

  const recentSummaries = sortedPrior
    .filter((c) => Boolean(c.summary))
    .map((c) => ({ no: c.no, summary: c.summary! }));

  const prevChapter = params.priorChapters.find((c) => c.no === params.chapterNo - 1);
  let prevTail = prevChapter ? lastWords(prevChapter.text, 600) : '';

  const totalTokens = () =>
    estimateTokens({
      title: params.project.title,
      synopsis: params.project.synopsis,
      arc: { title: params.arc.title, goal: params.arc.goal, ending: params.arc.ending },
      chapterOutline,
      pinnedBible,
      matchedBible,
      skills: params.skills.map((s) => s.content),
      ledger: { characters: params.ledger.characters, world: params.ledger.world },
      recentSummaries,
      prevTail,
    });

  // 1. Trim oldest chapter summaries first
  while (totalTokens() > budget && recentSummaries.length > 0) {
    recentSummaries.shift();
  }
  // 2. Trim optional matched bible entries (pinned/hard_rule stay intact)
  while (totalTokens() > budget && matchedBible.length > 0) {
    matchedBible.pop();
  }
  // 3. Trim previous chapter tail if still over budget
  if (totalTokens() > budget && prevTail.length > 0) {
    prevTail = lastWords(prevTail, 200);
  }
  if (totalTokens() > budget && prevTail.length > 0) {
    prevTail = '';
  }

  return {
    project: params.project,
    arc: params.arc,
    chapterNo: params.chapterNo,
    chapterOutline,
    pinnedBible,
    matchedBible,
    skills: params.skills,
    ledger: params.ledger,
    recentSummaries,
    prevTail,
    estimatedTokens: totalTokens(),
  };
}

export async function buildContext(
  projectId: string,
  arcId: string,
  chapterNo: number,
  budgetTokens = CONTEXT_BUDGET_TOKENS,
): Promise<WritingContext> {
  const db = getAdminDb();
  const [projSnap, arcSnap, bibleSnap, ledgerSnap, chSnap] = await Promise.all([
    db.doc(`studioProjects/${projectId}`).get(),
    db.doc(`studioProjects/${projectId}/arcs/${arcId}`).get(),
    db.collection(`studioProjects/${projectId}/bible`).get(),
    db.doc(`studioProjects/${projectId}/ledgers/current`).get(),
    db.collection(`studioProjects/${projectId}/chapters`).where('no', '<', chapterNo).get(),
  ]);

  if (!projSnap.exists) throw new Error(`Studio project not found: ${projectId}`);
  if (!arcSnap.exists) throw new Error(`Arc not found: ${arcId}`);

  const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });
  const arc = ArcSchema.parse({ ...arcSnap.data(), id: arcSnap.id });
  const bible = bibleSnap.docs.map((d) => BibleEntrySchema.parse({ ...d.data(), id: d.id }));
  const ledger = ledgerSnap.exists
    ? LedgerSchema.parse({ ...ledgerSnap.data(), id: 'current' })
    : LedgerSchema.parse({
        id: 'current',
        stale: false,
        version: 0,
        lastChapterNo: 0,
        characters: {},
        world: {},
        updatedAt: new Date().toISOString(),
      });
  const priorChapters = chSnap.docs.map((d) => StudioChapterSchema.parse(d.data()));

  const skills: Skill[] = [];
  for (const sid of project.skillIds) {
    const sSnap = await db.doc(`skills/${sid}`).get();
    if (sSnap.exists) skills.push(SkillSchema.parse({ ...sSnap.data(), id: sSnap.id }));
  }

  return assembleWritingContext({
    project,
    arc,
    chapterNo,
    bible,
    skills,
    ledger,
    priorChapters,
    budgetTokens,
  });
}
