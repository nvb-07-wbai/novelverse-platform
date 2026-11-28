import {
  ArcSchema,
  BibleEntrySchema,
  CanonUpdateOutputSchema,
  CheckChapterOutputSchema,
  PendingCanonPatchSchema,
  RewriteOutputSchema,
  StudioChapterSchema,
  StudioProjectSchema,
  ViolationSchema,
  type BibleEntry,
} from '@novelverse/shared';
import { generate, QuotaError } from '../../ai/gateway.js';
import {
  buildCanonUpdatePrompt,
  buildCheckChapterPrompt,
  buildRewritePrompt,
} from '../../ai/prompts/studioWrite.js';
import { getAdminDb } from '../../data/firestore.js';
import { JobError, registerHandler, type Handler } from '../../runner/handlers.js';
import { commitLedgerDiff } from './applyLedgerDiff.js';
import { buildContext } from './context.js';
import { extractCheckViolations, writeStudioChapterTx } from './writeArc.js';

export interface StudioReviewDeps {
  generateFn?: typeof generate;
  buildContextFn?: typeof buildContext;
}

function pad4(no: number): string {
  return String(no).padStart(4, '0');
}

export function createStudioReviewHandlers(deps: StudioReviewDeps = {}) {
  const gen = deps.generateFn ?? generate;
  const loadCtx = deps.buildContextFn ?? buildContext;

  const studio_rewrite: Handler<'studio_rewrite'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId, chapterNo, instructions, violationIds } = job.payload;
    const chRef = db.doc(`studioProjects/${projectId}/chapters/${pad4(chapterNo)}`);
    const [chSnap, bibleSnap] = await Promise.all([
      chRef.get(),
      db.collection(`studioProjects/${projectId}/bible`).get(),
    ]);
    if (!chSnap.exists) throw new JobError('INVALID_PAYLOAD', `Chapter ${chapterNo} not found`);

    const chapter = StudioChapterSchema.parse(chSnap.data());
    const bible = bibleSnap.docs
      .map((d) => BibleEntrySchema.parse({ ...d.data(), id: d.id }))
      .filter((b) => b.suggestionState === 'kept' || b.suggestionState === 'edited');

    const violations = [];
    for (const vid of violationIds) {
      const vSnap = await db.doc(`studioProjects/${projectId}/violations/${vid}`).get();
      if (vSnap.exists) violations.push(ViolationSchema.parse({ ...vSnap.data(), id: vSnap.id }));
    }

    const prompt = buildRewritePrompt(chapter.text, instructions, violations, bible);
    try {
      const res = await gen({
        feature: 'rewrite',
        jobId: job.id,
        projectId,
        system: prompt.system,
        content: prompt.content,
        schema: RewriteOutputSchema,
        maxOutputTokens: 8192,
      });

      await writeStudioChapterTx(chRef, chapterNo, chapter.version, {
        pendingRewrite: {
          text: res.data.text,
          rationale: res.data.rationale,
          violationIds,
          createdAt: new Date().toISOString(),
        },
        updatedAt: new Date().toISOString(),
      });
      await ctx.progress(1, 1);
      return { status: 'done', result: { chapterNo } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  const studio_canon_update: Handler<'studio_canon_update'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId, violationId } = job.payload;
    const vRef = db.doc(`studioProjects/${projectId}/violations/${violationId}`);
    const [projSnap, vSnap, bibleSnap, arcsSnap] = await Promise.all([
      db.doc(`studioProjects/${projectId}`).get(),
      vRef.get(),
      db.collection(`studioProjects/${projectId}/bible`).get(),
      db.collection(`studioProjects/${projectId}/arcs`).get(),
    ]);
    if (!projSnap.exists || !vSnap.exists) {
      throw new JobError('INVALID_PAYLOAD', 'Project or Violation not found');
    }
    const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });
    const violation = ViolationSchema.parse({ ...vSnap.data(), id: vSnap.id });
    const bible = bibleSnap.docs.map((d) => BibleEntrySchema.parse({ ...d.data(), id: d.id }));
    const arcs = arcsSnap.docs.map((d) => ArcSchema.parse({ ...d.data(), id: d.id }));

    const match: BibleEntry | null =
      bible.find(
        (b) =>
          b.suggestionState !== 'dropped' &&
          b.title.toLowerCase() === violation.ruleTitle.toLowerCase(),
      ) ?? null;

    const prompt = buildCanonUpdatePrompt(violation, match, project, arcs);
    try {
      const res = await gen({
        feature: 'canon_update',
        jobId: job.id,
        projectId,
        system: prompt.system,
        content: prompt.content,
        schema: CanonUpdateOutputSchema,
        maxOutputTokens: 4096,
      });

      const now = new Date().toISOString();
      const targetId = match?.id ?? `canon-${violation.id}`;
      const pendingCanonPatch = PendingCanonPatchSchema.parse({
        entryId: targetId,
        isNew: !match,
        kind: match?.kind ?? 'world',
        title: res.data.entry_patch.title,
        body: res.data.entry_patch.body,
        ...(res.data.synopsis_patch ? { synopsisPatch: res.data.synopsis_patch } : {}),
        createdAt: now,
      });

      await vRef.update({ pendingCanonPatch });
      await ctx.progress(1, 1);
      return { status: 'done', result: { pendingCanonPatch } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  const studio_recheck: Handler<'studio_recheck'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId, from, to } = job.payload;
    const projSnap = await db.doc(`studioProjects/${projectId}`).get();
    if (!projSnap.exists) throw new JobError('INVALID_PAYLOAD', 'Project not found');
    const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });

    let checked = 0;
    const total = Math.max(1, to - from + 1);
    for (let no = from; no <= to; no += 1) {
      const no4 = pad4(no);
      const chRef = db.doc(`studioProjects/${projectId}/chapters/${no4}`);
      const chSnap = await chRef.get();
      if (!chSnap.exists) continue;
      const chapter = StudioChapterSchema.parse(chSnap.data());
      if (!chapter.text.trim()) continue;

      const wctx = await loadCtx(projectId, chapter.arcId, no);
      const checkPrompt = buildCheckChapterPrompt(wctx, chapter.text, project.imagePromptsEnabled);
      try {
        const res = await gen({
          feature: 'check_chapter',
          jobId: job.id,
          projectId,
          system: checkPrompt.system,
          content: checkPrompt.content,
          schema: CheckChapterOutputSchema,
          maxOutputTokens: 4096,
        });
        const parsed = CheckChapterOutputSchema.parse(res.data);
        const now = new Date().toISOString();
        const { violations, hasCritical } = extractCheckViolations(no, parsed, now);
        const batch = db.batch();
        for (const v of violations) {
          batch.set(db.doc(`studioProjects/${projectId}/violations/${v.id}`), v);
        }
        await batch.commit();

        if (!hasCritical) {
          await commitLedgerDiff(projectId, no, parsed.ledger_diff);
        }
        await writeStudioChapterTx(chRef, no, chapter.version, {
          needsRecheck: false,
          summary: parsed.summary,
          status: hasCritical ? 'needs_review' : violations.length > 0 ? 'needs_rewrite' : 'checked',
          updatedAt: now,
        });
        checked += 1;
        await ctx.progress(no - from + 1, total);
      } catch (err) {
        if (err instanceof QuotaError) return { status: 'paused_quota' };
        throw err;
      }
    }

    const ledgerRef = db.doc(`studioProjects/${projectId}/ledgers/current`);
    if ((await ledgerRef.get()).exists) {
      await ledgerRef.update({ stale: false, updatedAt: new Date().toISOString() });
    }
    return { status: 'done', result: { checked } };
  };

  return { studio_rewrite, studio_canon_update, studio_recheck };
}

export function registerStudioReviewHandlers(): void {
  const h = createStudioReviewHandlers();
  registerHandler('studio_rewrite', h.studio_rewrite);
  registerHandler('studio_canon_update', h.studio_canon_update);
  registerHandler('studio_recheck', h.studio_recheck);
}
