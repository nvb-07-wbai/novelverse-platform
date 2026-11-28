import {
  BibleEntrySchema,
  CoverPromptsOutputSchema,
  StudioProjectSchema,
  VisualBibleOutputSchema,
} from '@novelverse/shared';
import { generate, QuotaError } from '../../ai/gateway.js';
import { buildCoverPromptsPrompt, buildVisualBiblePrompt } from '../../ai/prompts/studioVisual.js';
import { getAdminDb } from '../../data/firestore.js';
import { getDriveFolders, padChapterNo } from '../../data/stories.js';
import { JobError, registerHandler, type Handler } from '../../runner/handlers.js';
import type { DriveClient } from '../../storage/drive.js';

const MAX_IMAGE_BYTES = 700 * 1024;

function isWebpBuffer(buf: Buffer): boolean {
  return (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

export function createStudioVisualHandlers(
  drive: DriveClient,
  deps: { generateFn?: typeof generate } = {},
) {
  const gen = deps.generateFn ?? generate;

  const studio_visual_bible: Handler<'studio_visual_bible'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId, styleHint } = job.payload;
    const projSnap = await db.doc(`studioProjects/${projectId}`).get();
    if (!projSnap.exists) throw new JobError('INVALID_PAYLOAD', 'Project not found');
    const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });
    const bibleSnap = await db.collection(`studioProjects/${projectId}/bible`).get();
    const bible = bibleSnap.docs.map((d) => BibleEntrySchema.parse({ ...d.data(), id: d.id }));

    const prompt = buildVisualBiblePrompt(project, bible, styleHint);
    try {
      const res = await gen({
        feature: 'visual_bible',
        jobId: job.id,
        projectId,
        system: prompt.system,
        content: prompt.content,
        schema: VisualBibleOutputSchema,
        maxOutputTokens: 3072,
      });
      await db.doc(`studioProjects/${projectId}`).update({
        visualStyle: res.data.visual_style,
        characterCards: res.data.character_cards,
        updatedAt: new Date().toISOString(),
      });
      await ctx.progress(1, 1);
      return { status: 'done', result: { cards: res.data.character_cards.length } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  const studio_cover_prompts: Handler<'studio_cover_prompts'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId } = job.payload;
    const projSnap = await db.doc(`studioProjects/${projectId}`).get();
    if (!projSnap.exists) throw new JobError('INVALID_PAYLOAD', 'Project not found');
    const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });

    const prompt = buildCoverPromptsPrompt(project);
    try {
      const res = await gen({
        feature: 'cover_prompts',
        jobId: job.id,
        projectId,
        system: prompt.system,
        content: prompt.content,
        schema: CoverPromptsOutputSchema,
        maxOutputTokens: 2048,
      });
      await db.doc(`studioProjects/${projectId}`).update({
        coverPrompts: res.data.options,
        updatedAt: new Date().toISOString(),
      });
      await ctx.progress(1, 1);
      return { status: 'done', result: { options: res.data.options.length } };
    } catch (err) {
      if (err instanceof QuotaError) return { status: 'paused_quota' };
      throw err;
    }
  };

  const upload_image: Handler<'upload_image'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId, chapterNo, asCover, dataBase64 } = job.payload;
    const rawB64 = dataBase64.replace(/^data:image\/\w+;base64,/, '');
    const buf = Buffer.from(rawB64, 'base64');

    if (buf.byteLength === 0 || buf.byteLength > MAX_IMAGE_BYTES) {
      throw new JobError('INVALID_PAYLOAD', `Image size must be 1..${MAX_IMAGE_BYTES} bytes (WebP)`);
    }
    if (!isWebpBuffer(buf)) {
      throw new JobError('INVALID_PAYLOAD', 'Only WebP images (RIFF....WEBP) are accepted');
    }

    const projRef = db.doc(`studioProjects/${projectId}`);
    const projSnap = await projRef.get();
    if (!projSnap.exists) throw new JobError('INVALID_PAYLOAD', 'Project not found');
    const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });

    let folderKey: 'library' | 'private' = 'private';
    if (project.publishedStoryId) {
      const stSnap = await db.doc(`stories/${project.publishedStoryId}`).get();
      if (stSnap.exists && stSnap.data()?.visibility === 'shared') folderKey = 'library';
    }
    const folders = await getDriveFolders();
    const targetFolderId = folders[folderKey];

    const assetId = `img_${projectId}_${asCover ? 'cover' : `ch${chapterNo ?? 0}`}_${Date.now().toString(36)}`;
    const uploaded = await drive.uploadFile(targetFolderId, `${assetId}.webp`, buf, 'image/webp');
    const now = new Date().toISOString();

    await db.doc(`assets/${assetId}`).set({
      id: assetId,
      kind: asCover ? 'cover' : 'illustration',
      driveFileId: uploaded.fileId,
      folder: folderKey,
      mime: 'image/webp',
      bytes: uploaded.bytes,
      sha256: uploaded.sha256,
      ...(project.publishedStoryId ? { storyId: project.publishedStoryId } : {}),
      createdAt: now,
    });

    if (asCover) {
      await projRef.update({ coverAssetId: assetId, updatedAt: now });
      if (project.publishedStoryId) {
        await db.doc(`stories/${project.publishedStoryId}`).update({ coverAssetId: assetId, updatedAt: now });
      }
    } else if (chapterNo) {
      const no4 = padChapterNo(chapterNo);
      const chRef = db.doc(`studioProjects/${projectId}/chapters/${no4}`);
      const chSnap = await chRef.get();
      if (chSnap.exists) {
        const prev = (chSnap.data()?.illustrationAssetIds as string[] | undefined) ?? [];
        await chRef.update({ illustrationAssetIds: [...prev, assetId], updatedAt: now });
      }
    }

    // SEC-46 / AC-10.3: scrub base64 payload from job document so Firestore jobs don't retain large image blobs
    const jobRef = db.doc(`jobs/${job.id}`);
    if ((await jobRef.get()).exists) {
      await jobRef.update({ 'payload.dataBase64': '[uploaded]' });
    }

    await ctx.progress(1, 1);
    return { status: 'done', result: { assetId, bytes: uploaded.bytes } };
  };

  return { studio_visual_bible, studio_cover_prompts, upload_image };
}

export function registerStudioVisualHandlers(drive: DriveClient): void {
  const h = createStudioVisualHandlers(drive);
  registerHandler('studio_visual_bible', h.studio_visual_bible);
  registerHandler('studio_cover_prompts', h.studio_cover_prompts);
  registerHandler('upload_image', h.upload_image);
}
