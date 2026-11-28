import { collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, setDoc, startAt, updateDoc } from 'firebase/firestore';
import {
  AssetSchema,
  buildCatalog,
  ChapterSchema,
  GlossaryTermSchema,
  StorySchema,
  type Asset,
  type Chapter,
  type GlossaryTerm,
  type Story,
} from '@novelverse/shared';
import { getFirestoreDb } from './firebase.js';

export async function getStory(id: string): Promise<Story | null> {
  const snap = await getDoc(doc(getFirestoreDb(), 'stories', id));
  if (!snap.exists()) return null;
  return StorySchema.parse({ ...snap.data(), id: snap.id });
}

export async function listAllStories(): Promise<Story[]> {
  const snap = await getDocs(collection(getFirestoreDb(), 'stories'));
  return snap.docs
    .map((d) => StorySchema.safeParse({ ...d.data(), id: d.id }))
    .filter((r) => r.success)
    .map((r) => r.data);
}

export async function updateStoryMeta(
  id: string,
  patch: Partial<Pick<Story, 'title' | 'author' | 'description' | 'status' | 'tags'>>,
): Promise<void> {
  const db = getFirestoreDb();
  const now = new Date().toISOString();
  await updateDoc(doc(db, 'stories', id), { ...patch, updatedAt: now });

  const stories = await listAllStories();
  const prevCat = await getDoc(doc(db, 'catalog', 'shared'));
  const nextVersion = Number(prevCat.data()?.version ?? 0) + 1;
  for (const scope of ['shared', 'private'] as const) {
    const chunks = buildCatalog(stories, scope, nextVersion, now);
    for (let idx = 0; idx < chunks.length; idx += 1) {
      const docId = idx === 0 ? scope : `${scope}_${idx + 1}`;
      await setDoc(doc(db, 'catalog', docId), chunks[idx]!);
    }
  }
}

export async function listChapters(
  storyId: string,
  page: { from: number; size: number },
): Promise<Chapter[]> {
  const q = query(
    collection(getFirestoreDb(), 'stories', storyId, 'chapters'),
    orderBy('no', 'asc'),
    startAt(page.from),
    limit(page.size),
  );
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => ChapterSchema.safeParse(d.data()))
    .filter((r) => r.success)
    .map((r) => r.data);
}

export async function getChapter(storyId: string, no: number): Promise<Chapter | null> {
  const no4 = String(no).padStart(4, '0');
  const snap = await getDoc(doc(getFirestoreDb(), 'stories', storyId, 'chapters', no4));
  if (!snap.exists()) return null;
  return ChapterSchema.parse(snap.data());
}

export async function getAsset(id: string): Promise<Asset | null> {
  const snap = await getDoc(doc(getFirestoreDb(), 'assets', id));
  if (!snap.exists()) return null;
  return AssetSchema.parse({ ...snap.data(), id: snap.id });
}

export async function listGlossary(storyId: string): Promise<GlossaryTerm[]> {
  const snap = await getDocs(collection(getFirestoreDb(), 'stories', storyId, 'glossary'));
  return snap.docs
    .map((d) => GlossaryTermSchema.safeParse({ ...d.data(), id: d.id }))
    .filter((r) => r.success)
    .map((r) => r.data);
}

export async function saveGlossaryTerm(storyId: string, term: GlossaryTerm): Promise<void> {
  const valid = GlossaryTermSchema.parse(term);
  await setDoc(doc(getFirestoreDb(), 'stories', storyId, 'glossary', valid.id), valid);
}

export async function deleteGlossaryTerm(storyId: string, termId: string): Promise<void> {
  await deleteDoc(doc(getFirestoreDb(), 'stories', storyId, 'glossary', termId));
}
