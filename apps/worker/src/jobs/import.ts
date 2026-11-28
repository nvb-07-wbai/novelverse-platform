import crypto from 'node:crypto';
import { normalizeText, sha256Hex, slugify, StorySchema, type Story } from '@novelverse/shared';
import { getAdminDb } from '../data/firestore.js';
import { getDriveFolders, padChapterNo, rebuildCatalogDocs } from '../data/stories.js';
import { JobError, registerHandler, type Handler } from '../runner/handlers.js';
import type { ChapterRef, SourceAdapter, StoryMeta } from '../sources/adapter.js';
import { SourceError } from '../sources/politeFetch.js';
import { adapterFor, BUILTIN_ADAPTERS } from '../sources/registry.js';
import type { DriveClient } from '../storage/drive.js';

function mapSourceError(err: unknown): never {
  if (err instanceof JobError) throw err;
  if (err instanceof SourceError) throw new JobError(err.code, err.message);
  throw new JobError('TRANSIENT', err instanceof Error ? err.message : 'Source error');
}

async function findDuplicateStory(title: string, author: string): Promise<Story | null> {
  const target = `${slugify(title)}|${slugify(author)}`;
  const snap = await getAdminDb().collection('stories').get();
  for (const d of snap.docs) {
    const parsed = StorySchema.safeParse({ ...d.data(), id: d.id });
    if (parsed.success && `${slugify(parsed.data.title)}|${slugify(parsed.data.author)}` === target) {
      return parsed.data;
    }
  }
  return null;
}

async function saveImportedChapter(
  drive: DriveClient,
  storyId: string,
  ref: ChapterRef,
  language: string,
  driveFolderId: string,
  rawFolderId: string,
): Promise<void> {
  const db = getAdminDb();
  const no4 = padChapterNo(ref.no);
  const now = new Date().toISOString();

  if (ref.locked) {
    await db.doc(`stories/${storyId}/chapters/${no4}`).set({
      no: ref.no,
      title: ref.title,
      state: 'locked',
      sourceUrl: ref.url,
      translation: { status: 'none' },
      audio: { status: 'none' },
      updatedAt: now,
    });
    return;
  }

  const rawText = await drive.uploadFile(
    language === 'vi' ? driveFolderId : rawFolderId,
    `${storyId}-${no4}${language === 'vi' ? '.txt' : '.raw.txt'}`,
    Buffer.from(`# ${ref.title}\n\n${ref.url}`, 'utf8'),
    'text/plain; charset=utf-8',
  );
  void rawText;
}

async function writeChapterFromSource(
  drive: DriveClient,
  adapter: SourceAdapter,
  storyId: string,
  ref: ChapterRef,
  language: string,
  privateFolderId: string,
): Promise<void> {
  const db = getAdminDb();
  const no4 = padChapterNo(ref.no);
  const now = new Date().toISOString();

  if (ref.locked) {
    await db.doc(`stories/${storyId}/chapters/${no4}`).set({
      no: ref.no,
      title: ref.title,
      state: 'locked',
      sourceUrl: ref.url,
      translation: { status: 'none' },
      audio: { status: 'none' },
      updatedAt: now,
    });
    return;
  }

  const cleanBody = normalizeText(await adapter.fetchChapter(ref));
  const fullBuf = Buffer.from(`# ${ref.title}\n\n${cleanBody}`, 'utf8');
  const [textHash, uploaded] = await Promise.all([
    sha256Hex(cleanBody),
    drive.uploadFile(
      privateFolderId,
      `${storyId}-${no4}${language === 'vi' ? '.txt' : '.raw.txt'}`,
      fullBuf,
      'text/plain; charset=utf-8',
    ),
  ]);

  const isVi = language === 'vi';
  const assetId = `asset_${storyId}_${no4}_${isVi ? 'vi' : 'raw'}`;
  await db.doc(`assets/${assetId}`).set({
    id: assetId,
    kind: isVi ? 'chapter_text' : 'chapter_raw',
    driveFileId: uploaded.fileId,
    folder: 'private',
    mime: 'text/plain; charset=utf-8',
    bytes: uploaded.bytes,
    sha256: uploaded.sha256,
    storyId,
    createdAt: now,
  });

  await db.doc(`stories/${storyId}/chapters/${no4}`).set({
    no: ref.no,
    title: ref.title,
    state: isVi ? 'ok' : 'raw_only',
    ...(isVi ? { textAssetId: assetId } : { rawAssetId: assetId }),
    textHash,
    wordCount: cleanBody ? cleanBody.split(/\s+/).length : 0,
    sourceUrl: ref.url,
    translation: { status: 'none' },
    audio: { status: 'none' },
    updatedAt: now,
  });
}

void saveImportedChapter;

export function createImportHandlers(
  drive: DriveClient,
  adapters: readonly SourceAdapter[] = BUILTIN_ADAPTERS,
) {
  const importStory: Handler<'import'> = async (job, ctx) => {
    const adapter = adapterFor(job.payload.url, adapters);
    if (!adapter) {
      throw new JobError('UNSUPPORTED_SITE', `No adapter registered for ${job.payload.url}`);
    }

    let meta: StoryMeta;
    let refs: ChapterRef[];
    try {
      meta = await adapter.fetchStory(job.payload.url);
    } catch (err) {
      mapSourceError(err);
    }

    let storyId = job.payload.mergeIntoStoryId;
    if (!storyId) {
      const dup = await findDuplicateStory(meta.title, meta.author);
      if (dup) {
        return {
          status: 'needs_input',
          question: `Phát hiện truyện trùng "${dup.title}" (${dup.author}). Chọn gộp vào ${dup.id} hoặc tạo mới.`,
        };
      }
      storyId = `${slugify(meta.title) || 'story'}-${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      await getAdminDb().doc(`stories/${storyId}`).set(
        StorySchema.parse({
          id: storyId,
          title: meta.title,
          author: meta.author,
          description: meta.description,
          status: meta.status === 'completed' ? 'completed' : 'ongoing',
          origin: 'imported',
          visibility: 'private',
          language: meta.language === 'vi' ? 'vi' : 'vi',
          sourceLanguage: meta.language,
          sources: [{ url: job.payload.url, site: adapter.site, lastCheckedAt: now, lastSeenChapter: 0 }],
          tags: [],
          chapterCount: 0,
          audioReadyCount: 0,
          createdAt: now,
          updatedAt: now,
        }),
      );
    }

    try {
      refs = await adapter.listChapters(job.payload.url);
    } catch (err) {
      mapSourceError(err);
    }

    const folders = await getDriveFolders();
    const doneUpTo = ((job.checkpoint as { doneUpTo?: number } | undefined)?.doneUpTo ?? 0);
    const pending = refs.filter((r) => r.no > doneUpTo);

    for (let i = 0; i < pending.length; i += 1) {
      if (await ctx.isCancelled()) return { status: 'done', result: { storyId, cancelled: true } };
      const ref = pending[i]!;
      try {
        await writeChapterFromSource(drive, adapter, storyId, ref, meta.language, folders.private);
      } catch (err) {
        mapSourceError(err);
      }
      await ctx.checkpoint({ doneUpTo: ref.no });
      if ((i + 1) % 10 === 0 || i === pending.length - 1) {
        await ctx.progress(i + 1, pending.length);
      }
    }

    const now = new Date().toISOString();
    const lastSeen = refs.at(-1)?.no ?? doneUpTo;
    await getAdminDb().doc(`stories/${storyId}`).update({
      chapterCount: refs.length,
      sources: [{ url: job.payload.url, site: adapter.site, lastCheckedAt: now, lastSeenChapter: lastSeen }],
      updatedAt: now,
    });
    await rebuildCatalogDocs();
    return { status: 'done', result: { storyId, chapterCount: refs.length } };
  };

  const check_update: Handler<'check_update'> = async (job, ctx) => {
    const db = getAdminDb();
    const snap = await db.doc(`stories/${job.payload.storyId}`).get();
    if (!snap.exists) throw new JobError('INVALID_PAYLOAD', 'Story not found');
    const story = StorySchema.parse({ ...snap.data(), id: snap.id });
    const source = story.sources[0];
    if (!source) throw new JobError('INVALID_PAYLOAD', 'Story has no source URL');

    const adapter = adapterFor(source.url, adapters);
    if (!adapter) throw new JobError('UNSUPPORTED_SITE', `No adapter for ${source.url}`);

    let refs: ChapterRef[];
    try {
      refs = await adapter.listChapters(source.url);
    } catch (err) {
      mapSourceError(err);
    }

    const lastSeen = source.lastSeenChapter ?? 0;
    const newRefs = refs.filter((r) => r.no > lastSeen);
    const folders = await getDriveFolders();
    let lockedChapters = 0;

    for (let i = 0; i < newRefs.length; i += 1) {
      const ref = newRefs[i]!;
      if (ref.locked) lockedChapters += 1;
      try {
        await writeChapterFromSource(drive, adapter, story.id, ref, story.sourceLanguage, folders.private);
      } catch (err) {
        mapSourceError(err);
      }
      await ctx.progress(i + 1, newRefs.length);
    }

    const now = new Date().toISOString();
    await db.doc(`stories/${story.id}`).update({
      chapterCount: refs.length,
      sources: [{ ...source, lastCheckedAt: now, lastSeenChapter: refs.at(-1)?.no ?? lastSeen }],
      updatedAt: now,
    });
    await rebuildCatalogDocs();
    return { status: 'done', result: { newChapters: newRefs.length, lockedChapters } };
  };

  return { import: importStory, check_update };
}

export function registerImportHandlers(drive: DriveClient): void {
  const handlers = createImportHandlers(drive);
  registerHandler('import', handlers.import);
  registerHandler('check_update', handlers.check_update);
}
