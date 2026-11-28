import {
  ArcSchema,
  BibleEntrySchema,
  ResearchOutputSchema,
  DraftBibleOutputSchema,
  SynopsisOutputSchema,
  StoryOutlineOutputSchema,
  ArcOutlineOutputSchema,
  StudioProjectSchema,
  ResearchReportSchema,
  slugify,
  type Arc,
  type BibleEntry,
} from '@novelverse/shared';
import { generate, QuotaError } from '../../ai/gateway.js';
import {
  buildArcOutlinePrompt,
  buildDraftBiblePrompt,
  buildResearchPrompt,
  buildStoryOutlinePrompt,
  buildSynopsisPrompt,
} from '../../ai/prompts/studio.js';
import { getAdminDb } from '../../data/firestore.js';
import { registerHandler, type Handler } from '../../runner/handlers.js';

export interface StudioPlanningDeps {
  generateFn?: typeof generate;
}

function pad4(no: number): string {
  return String(no).padStart(4, '0');
}

async function loadProject(projectId: string) {
  const snap = await getAdminDb().doc(`studioProjects/${projectId}`).get();
  if (!snap.exists) throw new Error(`Studio project not found: ${projectId}`);
  return StudioProjectSchema.parse({ ...snap.data(), id: snap.id });
}

async function loadActiveBible(projectId: string): Promise<BibleEntry[]> {
  const snap = await getAdminDb().collection(`studioProjects/${projectId}/bible`).get();
  const all = snap.docs.map((d) => BibleEntrySchema.parse({ ...d.data(), id: d.id }));
  const active = all.filter((b) => b.suggestionState === 'kept' || b.suggestionState === 'edited');
  return active.length > 0 ? active : all.filter((b) => b.suggestionState !== 'dropped');
}

export function createStudioPlanningHandlers(deps: StudioPlanningDeps = {}) {
  const gen = deps.generateFn ?? generate;

  const studio_research: Handler<'studio_research'> = async (job, ctx) => {
    const project = await loadProject(job.payload.projectId);
    const prompt = buildResearchPrompt(project, job.payload.useWeb);
    try {
      const res = await gen({
        feature: 'research',
        jobId: job.id,
        projectId: project.id,
        system: prompt.system,
        content: prompt.content,
        schema: ResearchOutputSchema,
        maxOutputTokens: 2048,
      });
      const report = ResearchReportSchema.parse({
        id: job.id,
        useWeb: job.payload.useWeb,
        report: res.data,
        createdAt: new Date().toISOString(),
      });
      await getAdminDb().doc(`studioProjects/${project.id}/research/${job.id}`).set(report);
      await ctx.progress(1, 1);
      return { status: 'done', result: { researchId: job.id } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  const studio_draft_bible: Handler<'studio_draft_bible'> = async (job, ctx) => {
    const db = getAdminDb();
    const project = await loadProject(job.payload.projectId);
    const researchSnap = await db.doc(`studioProjects/${project.id}/research/${job.payload.researchId}`).get();
    if (!researchSnap.exists) throw new Error(`Research report not found: ${job.payload.researchId}`);
    const research = ResearchReportSchema.parse({ ...researchSnap.data(), id: researchSnap.id });

    let fanficContext: { sourceTitle: string; glossaryText: string; sampleExcerpt: string } | undefined;
    if (project.mode === 'fanfic' && project.sourceStoryId) {
      const storySnap = await db.doc(`stories/${project.sourceStoryId}`).get();
      const glossSnap = await db.collection(`stories/${project.sourceStoryId}/glossary`).limit(50).get();
      const glossaryText = glossSnap.docs.map((d) => `${d.data().source} => ${d.data().target}`).join(', ');
      fanficContext = {
        sourceTitle: String(storySnap.data()?.title ?? project.sourceStoryId),
        glossaryText,
        sampleExcerpt: String(storySnap.data()?.description ?? ''),
      };
    }

    const prompt = buildDraftBiblePrompt(project, research, fanficContext);
    try {
      const res = await gen({
        feature: 'draft_bible',
        jobId: job.id,
        projectId: project.id,
        system: prompt.system,
        content: prompt.content,
        schema: DraftBibleOutputSchema,
        maxOutputTokens: 4096,
      });
      const now = new Date().toISOString();
      const batch = db.batch();
      for (const [idx, item] of res.data.entries.entries()) {
        const id = `${slugify(item.title) || 'entry'}-${idx + 1}`;
        const entry = BibleEntrySchema.parse({
          id,
          kind: item.kind,
          title: item.title,
          body: item.body,
          keys: item.keys,
          alwaysInclude: item.always_include || item.kind === 'hard_rule',
          version: 1,
          suggestionState: 'pending',
          updatedAt: now,
        });
        batch.set(db.doc(`studioProjects/${project.id}/bible/${id}`), entry);
      }
      await batch.commit();
      await ctx.progress(1, 1);
      return { status: 'done', result: { count: res.data.entries.length } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  const studio_synopsis: Handler<'studio_synopsis'> = async (job, ctx) => {
    const project = await loadProject(job.payload.projectId);
    const bible = await loadActiveBible(project.id);
    const prompt = buildSynopsisPrompt(project, bible);
    try {
      const res = await gen({
        feature: 'synopsis',
        jobId: job.id,
        projectId: project.id,
        system: prompt.system,
        content: prompt.content,
        schema: SynopsisOutputSchema,
        maxOutputTokens: 2048,
      });
      await getAdminDb().doc(`studioProjects/${project.id}`).update({
        synopsisOptions: [...res.data.options],
        updatedAt: new Date().toISOString(),
      });
      await ctx.progress(1, 1);
      return { status: 'done', result: { optionsCount: res.data.options.length } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  const studio_outline: Handler<'studio_outline'> = async (job, ctx) => {
    const db = getAdminDb();
    const project = await loadProject(job.payload.projectId);
    const bible = await loadActiveBible(project.id);

    try {
      if (job.payload.scope === 'story') {
        const prompt = buildStoryOutlinePrompt(project, bible);
        const res = await gen({
          feature: 'outline',
          jobId: job.id,
          projectId: project.id,
          system: prompt.system,
          content: prompt.content,
          schema: StoryOutlineOutputSchema,
          maxOutputTokens: 4096,
        });
        const batch = db.batch();
        let cursor = 1;
        const createdIds: string[] = [];
        for (const [idx, item] of res.data.arcs.entries()) {
          const arcNo = idx + 1;
          const arcId = `arc-${String(arcNo).padStart(2, '0')}`;
          const endChapter = cursor + item.chapters_estimate - 1;
          const arc: Arc = ArcSchema.parse({
            id: arcId,
            no: arcNo,
            title: item.title,
            goal: item.goal,
            ending: item.ending,
            startChapter: cursor,
            endChapter,
            status: 'planned',
            chapterOutlines: [],
          });
          batch.set(db.doc(`studioProjects/${project.id}/arcs/${arcId}`), arc);
          createdIds.push(arcId);
          cursor = endChapter + 1;
        }
        await batch.commit();
        await ctx.progress(1, 1);
        return { status: 'done', result: { arcs: createdIds.length } };
      }

      if (!job.payload.arcId) throw new Error('arcId required for arc outline');
      const arcRef = db.doc(`studioProjects/${project.id}/arcs/${job.payload.arcId}`);
      const arcSnap = await arcRef.get();
      if (!arcSnap.exists) throw new Error(`Arc not found: ${job.payload.arcId}`);
      const arc = ArcSchema.parse({ ...arcSnap.data(), id: arcSnap.id });

      const prompt = buildArcOutlinePrompt(project, arc, bible);
      const res = await gen({
        feature: 'outline',
        jobId: job.id,
        projectId: project.id,
        system: prompt.system,
        content: prompt.content,
        schema: ArcOutlineOutputSchema,
        maxOutputTokens: 4096,
      });

      const validOutlines = res.data.chapters.filter(
        (c) => c.no >= arc.startChapter && c.no <= arc.endChapter,
      );
      const batch = db.batch();
      batch.update(arcRef, { chapterOutlines: validOutlines });
      const now = new Date().toISOString();
      for (const item of validOutlines) {
        const chRef = db.doc(`studioProjects/${project.id}/chapters/${pad4(item.no)}`);
        if (!(await chRef.get()).exists) {
          batch.set(chRef, {
            no: item.no,
            arcId: arc.id,
            title: `Chương ${item.no}`,
            text: '',
            textHash: '',
            wordCount: 0,
            status: 'planned',
            needsRecheck: false,
            imagePrompts: [],
            illustrationAssetIds: [],
            updatedAt: now,
          });
        }
      }
      await batch.commit();
      await ctx.progress(1, 1);
      return { status: 'done', result: { chapters: validOutlines.length } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  return { studio_research, studio_draft_bible, studio_synopsis, studio_outline };
}

export function registerStudioPlanningHandlers(): void {
  const h = createStudioPlanningHandlers();
  registerHandler('studio_research', h.studio_research);
  registerHandler('studio_draft_bible', h.studio_draft_bible);
  registerHandler('studio_synopsis', h.studio_synopsis);
  registerHandler('studio_outline', h.studio_outline);
}
