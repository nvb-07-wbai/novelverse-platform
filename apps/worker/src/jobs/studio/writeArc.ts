import {
  ArcSchema,
  CheckChapterOutputSchema,
  sha256Hex,
  StudioChapterSchema,
  StudioProjectSchema,
  WriteChapterOutputSchema,
  type Violation,
} from '@novelverse/shared';
import { generate, QuotaError } from '../../ai/gateway.js';
import { buildCheckChapterPrompt, buildWriteChapterPrompt } from '../../ai/prompts/studioWrite.js';
import { getAdminDb } from '../../data/firestore.js';
import { JobError, registerHandler, type Handler } from '../../runner/handlers.js';
import { commitLedgerDiff } from './applyLedgerDiff.js';
import { buildContext } from './context.js';

export class ChapterVersionConflictError extends Error {
  constructor(chapterNo: number, expected: number, actual: number) {
    super(`Studio chapter ${chapterNo} version conflict: expected ${expected}, found ${actual}`);
    this.name = 'ChapterVersionConflictError';
  }
}

export async function writeStudioChapterTx(
  chRef: FirebaseFirestore.DocumentReference,
  chapterNo: number,
  expectedVersion: number | undefined,
  data: Record<string, unknown>,
): Promise<number> {
  return getAdminDb().runTransaction(async (tx) => {
    const snap = await tx.get(chRef);
    const currentVersion = snap.exists ? Number(snap.data()?.version ?? 1) : 0;
    if (expectedVersion !== undefined && snap.exists && currentVersion !== expectedVersion) {
      throw new ChapterVersionConflictError(chapterNo, expectedVersion, currentVersion);
    }
    const nextVersion = snap.exists ? currentVersion + 1 : 1;
    tx.set(chRef, { ...data, version: nextVersion }, { merge: true });
    return nextVersion;
  });
}

export interface StudioWriteDeps {
  generateFn?: typeof generate;
  buildContextFn?: typeof buildContext;
}

function pad4(no: number): string {
  return String(no).padStart(4, '0');
}

export function extractCheckViolations(
  chapterNo: number,
  check: {
    violations: {
      severity: 'critical' | 'minor';
      rule_title: string;
      quote: string;
      explanation: string;
      suggestion: string;
    }[];
    outline_deviation: {
      deviates: boolean;
      affects_arc_ending: boolean;
      explanation: string;
    };
  },
  now: string,
): { violations: Violation[]; hasCritical: boolean } {
  const list: Violation[] = check.violations.map((v, i) => ({
    id: `v-${pad4(chapterNo)}-${i + 1}`,
    chapterNo,
    severity: v.severity,
    kind: 'rule',
    ruleTitle: v.rule_title,
    quote: v.quote,
    explanation: v.explanation,
    suggestion: v.suggestion,
    status: 'open',
    createdAt: now,
  }));

  if (check.outline_deviation.deviates) {
    const severe = check.outline_deviation.affects_arc_ending;
    list.push({
      id: `v-${pad4(chapterNo)}-outline`,
      chapterNo,
      severity: severe ? 'critical' : 'minor',
      kind: 'outline_deviation',
      affectsArcEnding: severe,
      ruleTitle: 'Lệch dàn ý Arc',
      quote: '',
      explanation: check.outline_deviation.explanation || 'Nội dung đi chệch dàn ý đã duyệt.',
      suggestion: severe ? 'Viết lại bám kết thúc Arc hoặc cập nhật dàn ý Arc.' : 'Kiểm tra lại nhịp chuyển.',
      status: 'open',
      createdAt: now,
    });
  }

  const hasCritical =
    check.outline_deviation.affects_arc_ending || list.some((v) => v.severity === 'critical');
  return { violations: list, hasCritical };
}

export function createStudioWriteHandlers(deps: StudioWriteDeps = {}) {
  const gen = deps.generateFn ?? generate;
  const loadCtx = deps.buildContextFn ?? buildContext;

  const studio_write_arc: Handler<'studio_write_arc'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId, arcId } = job.payload;
    const projRef = db.doc(`studioProjects/${projectId}`);
    const arcRef = db.doc(`studioProjects/${projectId}/arcs/${arcId}`);

    const [projSnap, arcSnap] = await Promise.all([projRef.get(), arcRef.get()]);
    if (!projSnap.exists || !arcSnap.exists) {
      throw new JobError('INVALID_PAYLOAD', 'Project or Arc not found');
    }
    const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });
    const arc = ArcSchema.parse({ ...arcSnap.data(), id: arcSnap.id });

    if (arc.status !== 'approved' && arc.status !== 'writing' && arc.status !== 'needs_review') {
      throw new JobError('INVALID_PAYLOAD', `Arc "${arc.title}" must be approved before writing`);
    }

    if (arc.status === 'needs_review') {
      const openSnap = await db
        .collection(`studioProjects/${projectId}/violations`)
        .where('status', '==', 'open')
        .get();
      const unresolvedCritical = openSnap.docs.some((d) => {
        const data = d.data();
        return (
          data.severity === 'critical' &&
          Number(data.chapterNo) >= arc.startChapter &&
          Number(data.chapterNo) <= arc.endChapter
        );
      });
      if (unresolvedCritical) {
        throw new JobError('INVALID_PAYLOAD', `Arc "${arc.title}" still has open critical violations`);
      }
    }

    await arcRef.update({ status: 'writing' });
    if (project.status === 'draft') {
      await projRef.update({ status: 'writing', updatedAt: new Date().toISOString() });
    }

    const doneUpTo = (job.checkpoint as { doneUpTo?: number } | undefined)?.doneUpTo ?? arc.startChapter - 1;
    const startNo = Math.max(arc.startChapter, doneUpTo + 1);
    const total = arc.endChapter - arc.startChapter + 1;
    let written = 0;

    for (let no = startNo; no <= arc.endChapter; no += 1) {
      if (await ctx.isCancelled()) {
        return { status: 'done', result: { written, cancelled: true } };
      }

      const no4 = pad4(no);
      const chRef = db.doc(`studioProjects/${projectId}/chapters/${no4}`);
      const existingSnap = await chRef.get();
      const existingChapter = existingSnap.exists
        ? StudioChapterSchema.parse(existingSnap.data())
        : null;

      // Preserve already-checked chapters without overwriting
      if (
        existingChapter &&
        existingChapter.text.trim().length > 0 &&
        (existingChapter.status === 'checked' || existingChapter.status === 'accepted') &&
        !existingChapter.needsRecheck
      ) {
        await ctx.checkpoint({ doneUpTo: no });
        await ctx.progress(no - arc.startChapter + 1, total);
        continue;
      }

      const wctx = await loadCtx(projectId, arcId, no);
      let draftTitle = existingChapter?.title ?? `Chương ${no}`;
      let draftText = existingChapter?.text ?? '';
      let currentVersion = existingChapter?.version;

      if (!existingChapter || draftText.trim().length === 0) {
        const writePrompt = buildWriteChapterPrompt(wctx);
        try {
          const wRes = await gen({
            feature: 'write_chapter',
            jobId: job.id,
            projectId,
            system: writePrompt.system,
            content: writePrompt.content,
            schema: WriteChapterOutputSchema,
            maxOutputTokens: 8192,
          });
          draftTitle = wRes.data.title;
          draftText = wRes.data.text.trim();
        } catch (err) {
          if (err instanceof QuotaError) return { status: 'paused_quota' };
          throw err;
        }

        const now = new Date().toISOString();
        const textHash = await sha256Hex(draftText);
        const wordCount = draftText ? draftText.split(/\s+/).length : 0;
        currentVersion = await writeStudioChapterTx(chRef, no, existingChapter?.version, {
          no,
          arcId,
          title: draftTitle,
          text: draftText,
          textHash,
          wordCount,
          status: 'drafted',
          needsRecheck: false,
          imagePrompts: existingChapter?.imagePrompts ?? [],
          illustrationAssetIds: existingChapter?.illustrationAssetIds ?? [],
          updatedAt: now,
        });
      }

      const checkPrompt = buildCheckChapterPrompt(wctx, draftText, project.imagePromptsEnabled);
      let checkData: ReturnType<typeof CheckChapterOutputSchema.parse>;
      try {
        const cRes = await gen({
          feature: 'check_chapter',
          jobId: job.id,
          projectId,
          system: checkPrompt.system,
          content: checkPrompt.content,
          schema: CheckChapterOutputSchema,
          maxOutputTokens: 4096,
        });
        checkData = CheckChapterOutputSchema.parse(cRes.data);
      } catch (err) {
        if (err instanceof QuotaError) return { status: 'paused_quota' };
        throw err;
      }

      const checkNow = new Date().toISOString();
      const { violations, hasCritical } = extractCheckViolations(no, checkData, checkNow);
      const imagePrompts = project.imagePromptsEnabled
        ? (checkData.image_prompts ?? []).map((p) => ({
            scene: p.scene,
            characterIds: p.character_ids,
            aspect: p.aspect,
          }))
        : [];

      const batch = db.batch();
      for (const v of violations) {
        batch.set(db.doc(`studioProjects/${projectId}/violations/${v.id}`), v);
      }

      if (hasCritical) {
        batch.set(db.doc(`studioProjects/${projectId}/ledgerDiffs/${no4}`), {
          id: no4,
          chapterNo: no,
          ops: checkData.ledger_diff,
          applied: false,
          createdAt: checkNow,
        });
        batch.update(arcRef, { status: 'needs_review' });
        await batch.commit();
        await writeStudioChapterTx(chRef, no, currentVersion, {
          status: 'needs_review',
          needsRecheck: false,
          summary: checkData.summary,
          imagePrompts,
          updatedAt: checkNow,
        });
        await ctx.checkpoint({ doneUpTo: no - 1 });
        return {
          status: 'needs_input',
          question: `Chương ${no} có vi phạm nghiêm trọng hoặc lệch kết thúc Arc. Hãy xử lý trong ViolationsPanel rồi tiếp tục.`,
        };
      }

      await batch.commit();
      await commitLedgerDiff(projectId, no, checkData.ledger_diff, wctx.ledger.version);
      await writeStudioChapterTx(chRef, no, currentVersion, {
        status: violations.length > 0 ? 'needs_rewrite' : 'checked',
        needsRecheck: false,
        summary: checkData.summary,
        imagePrompts,
        updatedAt: new Date().toISOString(),
      });

      written += 1;
      await ctx.checkpoint({ doneUpTo: no });
      await ctx.progress(no - arc.startChapter + 1, total);
    }

    await arcRef.update({ status: 'done' });
    return { status: 'done', result: { written } };
  };

  return { studio_write_arc };
}

export function registerStudioWriteHandlers(): void {
  const h = createStudioWriteHandlers();
  registerHandler('studio_write_arc', h.studio_write_arc);
}
