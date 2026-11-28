import {
  AssetSchema,
  normalizeText,
  sha256Hex,
  slugify,
  StorySchema,
  StudioChapterSchema,
  StudioProjectSchema,
  type StoryOrigin,
} from '@novelverse/shared';
import { markChapterAudioStale } from '../../data/audio.js';
import { getAdminDb } from '../../data/firestore.js';
import { getDriveFolders, padChapterNo, rebuildCatalogDocs } from '../../data/stories.js';
import { JobError, registerHandler, type Handler } from '../../runner/handlers.js';
import type { DriveClient } from '../../storage/drive.js';

export function createStudioPublishHandlers(drive: DriveClient) {
  const studio_publish: Handler<'studio_publish'> = async (job, ctx) => {
    const db = getAdminDb();
    const { projectId, visibility, confirmDerived } = job.payload;

    const projRef = db.doc(`studioProjects/${projectId}`);
    const projSnap = await projRef.get();
    if (!projSnap.exists) throw new JobError('INVALID_PAYLOAD', `Studio project not found: ${projectId}`);
    const project = StudioProjectSchema.parse({ ...projSnap.data(), id: projSnap.id });

    const origin: StoryOrigin = project.mode === 'fanfic' ? 'derived' : 'studio';
    if (origin === 'derived' && visibility === 'shared' && !confirmDerived) {
      throw new JobError('FORBIDDEN', 'Derived story requires explicit confirmDerived before sharing');
    }

    const storyId = project.publishedStoryId ?? (slugify(project.title) || project.id);
    const storyRef = db.doc(`stories/${storyId}`);
    const existingStorySnap = await storyRef.get();
    const existingStory = existingStorySnap.exists
      ? StorySchema.parse({ ...existingStorySnap.data(), id: storyId })
      : null;

    const folders = await getDriveFolders();
    const targetFolderKey: 'library' | 'private' = visibility === 'shared' ? 'library' : 'private';
    const targetFolderId = folders[targetFolderKey];

    // Move existing story assets if visibility changed
    if (existingStory && existingStory.visibility !== visibility) {
      const fromFolderKey = visibility === 'shared' ? 'private' : 'library';
      const oldAssets = await db.collection('assets').where('storyId', '==', storyId).get();
      for (const aDoc of oldAssets.docs) {
        const asset = AssetSchema.parse({ ...aDoc.data(), id: aDoc.id });
        if (asset.kind === 'chapter_raw' || asset.folder === targetFolderKey) continue;
        await drive.moveFile(asset.driveFileId, folders[fromFolderKey], targetFolderId);
        await aDoc.ref.update({ folder: targetFolderKey });
      }
    }

    // Link project cover asset if set
    if (project.coverAssetId) {
      const coverRef = db.doc(`assets/${project.coverAssetId}`);
      const coverSnap = await coverRef.get();
      if (coverSnap.exists) {
        const asset = AssetSchema.parse({ ...coverSnap.data(), id: coverSnap.id });
        if (asset.folder !== targetFolderKey) {
          const fromKey = asset.folder === 'library' ? 'library' : 'private';
          await drive.moveFile(asset.driveFileId, folders[fromKey], targetFolderId);
        }
        await coverRef.update({ storyId, folder: targetFolderKey });
      }
    }

    const chSnap = await db.collection(`studioProjects/${projectId}/chapters`).orderBy('no', 'asc').get();
    const studioChapters = chSnap.docs
      .map((d) => StudioChapterSchema.parse(d.data()))
      .filter((c) => c.text.trim().length > 0);

    const now = new Date().toISOString();
    let updatedCount = 0;

    for (const [idx, ch] of studioChapters.entries()) {
      const no4 = padChapterNo(ch.no);
      const clean = normalizeText(ch.text);
      const hash = ch.textHash || (await sha256Hex(clean));
      const libChRef = db.doc(`stories/${storyId}/chapters/${no4}`);
      const libChSnap = await libChRef.get();
      const prevLib = libChSnap.exists ? libChSnap.data() : undefined;
      const hashChanged = Boolean(prevLib?.textHash && prevLib.textHash !== hash);

      if (!libChSnap.exists || hashChanged) {
        const uploaded = await drive.uploadFile(
          targetFolderId,
          `${storyId}-${no4}.txt`,
          Buffer.from(`# ${ch.title}\n\n${clean}`, 'utf8'),
          'text/plain; charset=utf-8',
        );
        const assetId = `asset_${storyId}_${no4}_studio`;
        await db.doc(`assets/${assetId}`).set({
          id: assetId,
          kind: 'chapter_text',
          driveFileId: uploaded.fileId,
          folder: targetFolderKey,
          mime: 'text/plain; charset=utf-8',
          bytes: uploaded.bytes,
          sha256: uploaded.sha256,
          storyId,
          createdAt: now,
        });

        await libChRef.set(
          {
            no: ch.no,
            title: ch.title,
            state: 'ok',
            textAssetId: assetId,
            textHash: hash,
            wordCount: clean ? clean.split(/\s+/).length : 0,
            illustrationAssetIds: ch.illustrationAssetIds,
            translation: { status: 'none' },
            audio: hashChanged && prevLib?.audio?.status === 'ready'
              ? { status: 'stale', audioKey: prevLib.audio.audioKey }
              : prevLib?.audio ?? { status: 'none' },
            updatedAt: now,
          },
          { merge: true },
        );

        if (hashChanged && prevLib?.audio?.status === 'ready') {
          await markChapterAudioStale(storyId, ch.no);
        }
        updatedCount += 1;
      } else if (ch.illustrationAssetIds.length > 0) {
        await libChRef.update({
          illustrationAssetIds: ch.illustrationAssetIds,
          updatedAt: now,
        });
      }

      // Move any illustration assets attached to this chapter to target folder and associate storyId
      for (const illId of ch.illustrationAssetIds) {
        const illRef = db.doc(`assets/${illId}`);
        const illSnap = await illRef.get();
        if (illSnap.exists) {
          const ill = AssetSchema.parse({ ...illSnap.data(), id: illSnap.id });
          if (ill.folder !== targetFolderKey) {
            const fromKey = ill.folder === 'library' ? 'library' : 'private';
            await drive.moveFile(ill.driveFileId, folders[fromKey], targetFolderId);
          }
          await illRef.update({ storyId, folder: targetFolderKey });
        }
      }

      await ctx.progress(idx + 1, Math.max(1, studioChapters.length));
    }

    await storyRef.set(
      {
        id: storyId,
        title: project.title,
        author: existingStory?.author ?? 'NovelVerse Studio',
        description: project.synopsis ?? existingStory?.description ?? '',
        status: existingStory?.status ?? 'ongoing',
        origin,
        visibility,
        language: 'vi',
        sourceLanguage: 'vi',
        ...(project.coverAssetId ? { coverAssetId: project.coverAssetId } : {}),
        sourceProjectId: project.id,
        sources: existingStory?.sources ?? [],
        tags: existingStory?.tags ?? [],
        chapterCount: studioChapters.length,
        audioReadyCount: existingStory?.audioReadyCount ?? 0,
        createdAt: existingStory?.createdAt ?? now,
        updatedAt: now,
      },
      { merge: true },
    );

    await projRef.update({
      publishedStoryId: storyId,
      status: 'published',
      updatedAt: now,
    });
    await rebuildCatalogDocs();

    return { status: 'done', result: { storyId, chaptersPublished: studioChapters.length, updatedCount } };
  };

  return { studio_publish };
}

export function registerStudioPublishHandlers(drive: DriveClient): void {
  const h = createStudioPublishHandlers(drive);
  registerHandler('studio_publish', h.studio_publish);
}
