import type { AudioAsset, Chapter, SettingsTts, Story } from '@novelverse/shared';
import { AudioAssetSchema, ChapterSchema, SettingsTtsSchema, StorySchema } from '@novelverse/shared';
import { getAdminDb } from './firestore.js';
import { isOwnerUid } from './members.js';
import { padChapterNo, rebuildCatalogDocs } from './stories.js';

export { isOwnerUid };

export async function getSettingsTts(): Promise<SettingsTts> {
  const snap = await getAdminDb().doc('settings/tts').get();
  if (!snap.exists) {
    return SettingsTtsSchema.parse({
      providerChain: ['vieneu-gpu', 'vieneu-cpu'],
      voiceProfileId: 'vp1',
      voiceId: 'default',
    });
  }
  return SettingsTtsSchema.parse(snap.data());
}

export async function getReaderChapterProgress(uid: string, storyId: string): Promise<number> {
  const snap = await getAdminDb().doc(`progress/${uid}_${storyId}`).get();
  return Number(snap.data()?.chapterNo ?? 1);
}

export async function consumeReaderTtsQuota(
  uid: string,
  saigonDay: string,
  dailyLimit: number,
): Promise<boolean> {
  const db = getAdminDb();
  const ref = db.doc(`ttsDailyUsage/${uid}_${saigonDay}`);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const used = Number(snap.data()?.count ?? 0);
    if (used >= dailyLimit) return false;
    tx.set(ref, { uid, date: saigonDay, count: used + 1 }, { merge: true });
    return true;
  });
}

export async function getStoryAndChapter(
  storyId: string,
  chapterNo: number,
): Promise<{ story: Story; chapter: Chapter } | null> {
  const db = getAdminDb();
  const no4 = padChapterNo(chapterNo);
  const [storySnap, chapSnap] = await Promise.all([
    db.doc(`stories/${storyId}`).get(),
    db.doc(`stories/${storyId}/chapters/${no4}`).get(),
  ]);
  if (!storySnap.exists || !chapSnap.exists) return null;
  return {
    story: StorySchema.parse({ ...storySnap.data(), id: storySnap.id }),
    chapter: ChapterSchema.parse(chapSnap.data()),
  };
}

export async function getAudioAssetByKey(audioKey: string): Promise<AudioAsset | null> {
  const snap = await getAdminDb().doc(`audioAssets/${audioKey}`).get();
  if (!snap.exists) return null;
  return AudioAssetSchema.parse(snap.data());
}

export async function getAssetDriveFileId(assetId: string): Promise<string | null> {
  const snap = await getAdminDb().doc(`assets/${assetId}`).get();
  return (snap.data()?.driveFileId as string | undefined) ?? null;
}

export async function recountAudioReady(storyId: string): Promise<number> {
  const db = getAdminDb();
  const snap = await db
    .collection(`stories/${storyId}/chapters`)
    .where('audio.status', '==', 'ready')
    .count()
    .get();
  const count = snap.data().count;
  await db.doc(`stories/${storyId}`).update({
    audioReadyCount: count,
    updatedAt: new Date().toISOString(),
  });
  return count;
}

export async function linkChapterToAudio(
  storyId: string,
  chapterNo: number,
  audioKey: string,
): Promise<void> {
  const no4 = padChapterNo(chapterNo);
  await getAdminDb().doc(`stories/${storyId}/chapters/${no4}`).update({
    audio: { status: 'ready', audioKey },
    updatedAt: new Date().toISOString(),
  });
  await recountAudioReady(storyId);
  await rebuildCatalogDocs();
}

export async function saveNewAudioAsset(input: {
  assetId: string;
  driveFileId: string;
  folder: 'library' | 'private';
  bytes: number;
  sha256: string;
  storyId: string;
  audioKey: string;
  textHash: string;
  providerId: string;
  modelVersion: string;
  voiceId: string;
  durationSec: number;
}): Promise<void> {
  const db = getAdminDb();
  const now = new Date().toISOString();
  const batch = db.batch();
  batch.set(db.doc(`assets/${input.assetId}`), {
    id: input.assetId,
    kind: 'audio',
    driveFileId: input.driveFileId,
    folder: input.folder,
    mime: 'audio/mpeg',
    bytes: input.bytes,
    sha256: input.sha256,
    storyId: input.storyId,
    createdAt: now,
  });
  batch.set(db.doc(`audioAssets/${input.audioKey}`), {
    audioKey: input.audioKey,
    assetId: input.assetId,
    textHash: input.textHash,
    providerId: input.providerId,
    modelVersion: input.modelVersion,
    voiceId: input.voiceId,
    durationSec: input.durationSec,
    createdAt: now,
  });
  await batch.commit();
}

export async function markChapterAudioStale(storyId: string, chapterNo: number): Promise<void> {
  const db = getAdminDb();
  const no4 = padChapterNo(chapterNo);
  await db.doc(`stories/${storyId}/chapters/${no4}`).update({
    'audio.status': 'stale',
    updatedAt: new Date().toISOString(),
  });

  const prefix = `tts:${storyId}:${chapterNo}:`;
  const jobsSnap = await db
    .collection('jobs')
    .where('type', '==', 'tts')
    .where('payload.storyId', '==', storyId)
    .where('payload.chapterNo', '==', chapterNo)
    .get();
  for (const d of jobsSnap.docs) {
    if (d.id.startsWith(prefix)) {
      await d.ref.delete();
    }
  }
  await recountAudioReady(storyId);
  await rebuildCatalogDocs();
}
