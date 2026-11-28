import { collection, deleteDoc, doc, getDoc, getDocs, query, setDoc, where } from 'firebase/firestore';
import {
  ProgressSchema,
  ShelfSchema,
  type Progress,
  type ShelfItem,
  type ShelfStatus,
} from '@novelverse/shared';
import { getFirebaseAuth, getFirestoreDb } from './firebase.js';

function currentUid(): string {
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) throw new Error('Not authenticated');
  return uid;
}

export async function getProgress(storyId: string): Promise<Progress | null> {
  const uid = currentUid();
  const snap = await getDoc(doc(getFirestoreDb(), 'progress', `${uid}_${storyId}`));
  if (!snap.exists()) return null;
  const parsed = ProgressSchema.safeParse(snap.data());
  return parsed.success ? parsed.data : null;
}

export async function saveProgress(input: {
  storyId: string;
  chapterNo: number;
  mode: 'read' | 'listen';
  scrollRatio: number;
  positionSec: number;
}): Promise<void> {
  const uid = currentUid();
  const payload = ProgressSchema.parse({
    uid,
    ...input,
    scrollRatio: Math.max(0, Math.min(1, input.scrollRatio)),
    updatedAt: new Date().toISOString(),
  });
  await setDoc(doc(getFirestoreDb(), 'progress', `${uid}_${input.storyId}`), payload);
}

export async function listShelf(): Promise<ShelfItem[]> {
  const uid = currentUid();
  const snap = await getDocs(collection(getFirestoreDb(), 'profiles', uid, 'shelf'));
  return snap.docs
    .map((d) => ShelfSchema.safeParse({ ...d.data(), storyId: d.id }))
    .filter((r) => r.success)
    .map((r) => r.data);
}

export async function setShelf(
  storyId: string,
  input: { status: ShelfStatus; favorite?: boolean },
): Promise<void> {
  const uid = currentUid();
  const payload = ShelfSchema.parse({
    storyId,
    status: input.status,
    favorite: input.favorite ?? false,
    addedAt: new Date().toISOString(),
  });
  await setDoc(doc(getFirestoreDb(), 'profiles', uid, 'shelf', storyId), payload);
}

export async function deleteMyData(): Promise<void> {
  const uid = currentUid();
  const db = getFirestoreDb();

  const shelfSnap = await getDocs(collection(db, 'profiles', uid, 'shelf'));
  for (const d of shelfSnap.docs) {
    await deleteDoc(d.ref);
  }

  const progSnap = await getDocs(query(collection(db, 'progress'), where('uid', '==', uid)));
  for (const d of progSnap.docs) {
    await deleteDoc(d.ref);
  }

  await deleteDoc(doc(db, 'profiles', uid));
}
