import { collection, doc, getDoc, getDocs, limit, orderBy, query } from 'firebase/firestore';
import {
  AiUsageDailySchema,
  saigonDate,
  type AiUsageDaily,
} from '@novelverse/shared';
import { getFirestoreDb } from './firebase.js';

export async function getTodayAiUsage(): Promise<AiUsageDaily | null> {
  const snap = await getDoc(doc(getFirestoreDb(), 'aiUsageDaily', saigonDate()));
  if (!snap.exists()) return null;
  return AiUsageDailySchema.parse(snap.data());
}

export async function listRecentAiUsage(days = 30): Promise<AiUsageDaily[]> {
  const q = query(collection(getFirestoreDb(), 'aiUsageDaily'), orderBy('date', 'desc'), limit(days));
  const snap = await getDocs(q);
  return snap.docs
    .map((d) => AiUsageDailySchema.safeParse(d.data()))
    .filter((r) => r.success)
    .map((r) => r.data);
}
