import crypto from 'node:crypto';
import {
  buildCatalog,
  normalizeText,
  sha256Hex,
  slugify,
  StorySchema,
  type SettingsApp,
  type Story,
  type StoryOrigin,
} from '@novelverse/shared';
import type { DriveClient } from '../storage/drive.js';
import { getAdminDb } from './firestore.js';

export interface NewStoryInput {
  title: string;
  author: string;
  description?: string;
  origin: StoryOrigin;
  language?: string;
  sourceLanguage?: string;
}

export interface ChapterTextInput {
  title: string;
  text: string;
}

export function padChapterNo(no: number): string {
  return String(no).padStart(4, '0');
}

export async function getDriveFolders(): Promise<SettingsApp['driveFolders']> {
  const snap = await getAdminDb().doc('settings/app').get();
  const folders = snap.data()?.driveFolders as SettingsApp['driveFolders'] | undefined;
  if (!folders?.private || !folders?.library || !folders?.inbox) {
    throw new Error('settings/app.driveFolders is not initialized (run nv-worker init-drive)');
  }
  return folders;
}

async function writeCatalogScope(
  scope: 'shared' | 'private',
  stories: Story[],
  version: number,
  updatedAt: string,
): Promise<void> {
  const db = getAdminDb();
  const chunks = buildCatalog(stories, scope, version, updatedAt);
  const batch = db.batch();
  chunks.forEach((chunk, idx) => {
    const docId = idx === 0 ? scope : `${scope}_${idx + 1}`;
    batch.set(db.doc(`catalog/${docId}`), chunk);
  });
  await batch.commit();
}

export async function rebuildCatalogDocs(): Promise<{ sharedCount: number; privateCount: number }> {
  const db = getAdminDb();
  const snap = await db.collection('stories').get();
  const stories: Story[] = [];
  for (const d of snap.docs) {
    const parsed = StorySchema.safeParse({ ...d.data(), id: d.id });
    if (parsed.success) stories.push(parsed.data);
  }
  const existingShared = await db.doc('catalog/shared').get();
  const prevVersion = Number(existingShared.data()?.version ?? 0);
  const nextVersion = prevVersion + 1;
  const now = new Date().toISOString();

  await Promise.all([
    writeCatalogScope('shared', stories, nextVersion, now),
    writeCatalogScope('private', stories, nextVersion, now),
  ]);

  return {
    sharedCount: stories.filter((s) => s.visibility === 'shared').length,
    privateCount: stories.filter((s) => s.visibility === 'private').length,
  };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export async function createStoryWithChapters(
  drive: DriveClient,
  input: NewStoryInput,
  chapters: ChapterTextInput[],
  onProgress?: (done: number, total: number) => Promise<void>,
): Promise<string> {
  const db = getAdminDb();
  const folders = await getDriveFolders();
  const now = new Date().toISOString();
  const storyId = `${slugify(input.title) || 'story'}-${crypto.randomUUID().slice(0, 8)}`;

  const storyDoc: Story = StorySchema.parse({
    id: storyId,
    title: input.title,
    author: input.author,
    description: input.description ?? '',
    status: 'ongoing',
    origin: input.origin,
    visibility: 'private',
    language: input.language ?? 'vi',
    sourceLanguage: input.sourceLanguage ?? 'vi',
    sources: [],
    tags: [],
    chapterCount: chapters.length,
    audioReadyCount: 0,
    createdAt: now,
    updatedAt: now,
  });

  await db.doc(`stories/${storyId}`).set(storyDoc);

  const BATCH_LIMIT = 150;
  let batch = db.batch();
  let ops = 0;

  for (let i = 0; i < chapters.length; i += 1) {
    const chapter = chapters[i]!;
    const no = i + 1;
    const no4 = padChapterNo(no);
    const cleanBody = normalizeText(chapter.text);
    const fullText = `# ${chapter.title}\n\n${cleanBody}`;
    const buf = Buffer.from(fullText, 'utf8');
    const [textHash, uploaded] = await Promise.all([
      sha256Hex(cleanBody),
      drive.uploadFile(folders.private, `${storyId}-${no4}.txt`, buf, 'text/plain; charset=utf-8'),
    ]);

    const assetId = `asset_${storyId}_${no4}`;
    batch.set(db.doc(`assets/${assetId}`), {
      id: assetId,
      kind: 'chapter_text',
      driveFileId: uploaded.fileId,
      folder: 'private',
      mime: 'text/plain; charset=utf-8',
      bytes: uploaded.bytes,
      sha256: uploaded.sha256,
      storyId,
      createdAt: now,
    });

    batch.set(db.doc(`stories/${storyId}/chapters/${no4}`), {
      no,
      title: chapter.title,
      state: 'ok',
      textAssetId: assetId,
      textHash,
      wordCount: countWords(cleanBody),
      translation: { status: 'none' },
      audio: { status: 'none' },
      updatedAt: now,
    });

    ops += 2;
    if (ops >= BATCH_LIMIT * 2) {
      await batch.commit();
      batch = db.batch();
      ops = 0;
    }
    if (onProgress && (no % 20 === 0 || no === chapters.length)) {
      await onProgress(no, chapters.length);
    }
  }

  if (ops > 0) await batch.commit();
  await rebuildCatalogDocs();
  return storyId;
}
