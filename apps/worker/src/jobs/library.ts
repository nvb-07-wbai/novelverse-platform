import {
  AssetSchema,
  slugify,
  StorySchema,
  SuggestTagsOutputSchema,
  TagSchema,
  type Tag,
} from '@novelverse/shared';
import { generate } from '../ai/gateway.js';
import { buildSuggestTagsPrompt } from '../ai/prompts/suggestTags.js';
import { getAdminDb } from '../data/firestore.js';
import { setMemberDriveShared } from '../data/members.js';
import { getDriveFolders, rebuildCatalogDocs } from '../data/stories.js';
import { JobError, registerHandler, type Handler } from '../runner/handlers.js';
import type { DriveClient } from '../storage/drive.js';

async function resolveLibraryFolderId(): Promise<string | undefined> {
  const snap = await getAdminDb().doc('settings/app').get();
  return (snap.data()?.driveFolders as { library?: string } | undefined)?.library;
}

export function createLibraryHandlers(drive: DriveClient, deps: { generateFn?: typeof generate } = {}) {
  const share_library: Handler<'share_library'> = async (job, ctx) => {
    const folderId = await resolveLibraryFolderId();
    try {
      await (folderId ? drive.shareFolder(job.payload.email, folderId) : drive.shareFolder(job.payload.email));
    } catch (err) {
      throw new JobError('DRIVE_ERROR', err instanceof Error ? err.message : 'Drive share failed');
    }
    await setMemberDriveShared(job.payload.email, true);
    ctx.log.info({ email: job.payload.email }, 'Shared Drive library');
    return { status: 'done', result: { driveShared: true } };
  };

  const unshare_library: Handler<'unshare_library'> = async (job, ctx) => {
    const folderId = await resolveLibraryFolderId();
    try {
      await (folderId ? drive.unshareFolder(job.payload.email, folderId) : drive.unshareFolder(job.payload.email));
    } catch (err) {
      throw new JobError('DRIVE_ERROR', err instanceof Error ? err.message : 'Drive unshare failed');
    }
    await setMemberDriveShared(job.payload.email, false);
    ctx.log.info({ email: job.payload.email }, 'Unshared Drive library');
    return { status: 'done', result: { driveShared: false } };
  };

  const suggest_tags: Handler<'suggest_tags'> = async (job) => {
    const db = getAdminDb();
    const storySnap = await db.doc(`stories/${job.payload.storyId}`).get();
    if (!storySnap.exists) throw new JobError('INVALID_PAYLOAD', 'Story not found');
    const story = StorySchema.parse({ ...storySnap.data(), id: storySnap.id });
    const tagsSnap = await db.collection('tags').get();
    const existingTags: Tag[] = tagsSnap.docs
      .map((d) => TagSchema.safeParse({ ...d.data(), id: d.id }))
      .filter((r) => r.success)
      .map((r) => r.data);

    const prompt = buildSuggestTagsPrompt(story.title, story.description, existingTags);
    const res = await (deps.generateFn ?? generate)({
      feature: 'suggest_tags',
      jobId: job.id,
      system: prompt.system,
      content: prompt.content,
      schema: SuggestTagsOutputSchema,
      maxOutputTokens: 1024,
    });

    const existingIds = new Set(story.tags.map((t) => t.id));
    const nextTags = [...story.tags];
    for (const s of res.data.tags) {
      const id = s.id || slugify(s.name);
      if (!id || existingIds.has(id)) continue;
      existingIds.add(id);
      nextTags.push({ id, aiSuggested: true, approved: false });
      await db.doc(`tags/${id}`).set({ id, name: s.name, group: s.group }, { merge: true });
    }
    await db.doc(`stories/${story.id}`).update({ tags: nextTags, updatedAt: new Date().toISOString() });
    return { status: 'done', result: { added: nextTags.length - story.tags.length } };
  };

  const set_visibility: Handler<'set_visibility'> = async (job) => {
    const db = getAdminDb();
    const storySnap = await db.doc(`stories/${job.payload.storyId}`).get();
    if (!storySnap.exists) throw new JobError('INVALID_PAYLOAD', 'Story not found');
    const story = StorySchema.parse({ ...storySnap.data(), id: storySnap.id });

    if (story.origin === 'derived' && job.payload.visibility === 'shared' && !job.payload.confirmDerived) {
      throw new JobError('FORBIDDEN', 'Derived story requires explicit confirmation before sharing');
    }

    const targetFolder: 'library' | 'private' = job.payload.visibility === 'shared' ? 'library' : 'private';
    const fromFolder: 'library' | 'private' = targetFolder === 'library' ? 'private' : 'library';
    const folders = await getDriveFolders();

    const assetsSnap = await db.collection('assets').where('storyId', '==', story.id).get();
    for (const d of assetsSnap.docs) {
      const asset = AssetSchema.parse({ ...d.data(), id: d.id });
      if (asset.kind === 'chapter_raw' || asset.folder === targetFolder) continue;
      await drive.moveFile(asset.driveFileId, folders[fromFolder], folders[targetFolder]);
      await d.ref.update({ folder: targetFolder });
    }

    await db.doc(`stories/${story.id}`).update({
      visibility: job.payload.visibility,
      updatedAt: new Date().toISOString(),
    });
    await rebuildCatalogDocs();
    return { status: 'done', result: { visibility: job.payload.visibility } };
  };

  const delete_story: Handler<'delete_story'> = async (job) => {
    const db = getAdminDb();
    const storyId = job.payload.storyId;

    const assetsSnap = await db.collection('assets').where('storyId', '==', storyId).get();
    for (const d of assetsSnap.docs) {
      const asset = AssetSchema.parse({ ...d.data(), id: d.id });
      await drive.trashFile(asset.driveFileId);
      await d.ref.delete();
    }

    for (const sub of ['chapters', 'glossary']) {
      const subSnap = await db.collection(`stories/${storyId}/${sub}`).get();
      for (const d of subSnap.docs) await d.ref.delete();
    }
    await db.doc(`stories/${storyId}`).delete();
    await db.collection('auditLog').add({
      at: new Date().toISOString(),
      actorUid: job.createdBy,
      action: 'delete_story',
      target: `stories/${storyId}`,
      detail: { trashedAssets: assetsSnap.size },
    });
    await rebuildCatalogDocs();
    return { status: 'done', result: { deleted: storyId } };
  };

  const rebuild_catalog: Handler<'rebuild_catalog'> = async () => {
    const stats = await rebuildCatalogDocs();
    return { status: 'done', result: stats };
  };

  return {
    share_library,
    unshare_library,
    suggest_tags,
    set_visibility,
    delete_story,
    rebuild_catalog,
  };
}

export function registerLibraryHandlers(drive: DriveClient): void {
  const handlers = createLibraryHandlers(drive);
  registerHandler('share_library', handlers.share_library);
  registerHandler('unshare_library', handlers.unshare_library);
  registerHandler('suggest_tags', handlers.suggest_tags);
  registerHandler('set_visibility', handlers.set_visibility);
  registerHandler('delete_story', handlers.delete_story);
  registerHandler('rebuild_catalog', handlers.rebuild_catalog);
}
