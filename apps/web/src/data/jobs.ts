import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  type QueryConstraint,
} from 'firebase/firestore';
import type { ErrorCode, JobStatus, JobType, PayloadOf } from '@novelverse/shared';
import { getFirebaseAuth, getFirestoreDb } from './firebase.js';

export type Unsubscribe = () => void;

export interface JobView<T extends JobType = JobType> {
  id: string;
  type: T;
  payload: PayloadOf<T>;
  status: JobStatus;
  priority: number;
  attempts: number;
  maxAttempts: number;
  runAfter: string;
  progress?: { done: number; total: number; note?: string };
  result?: unknown;
  error?: { code: ErrorCode; message: string };
  createdBy: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
}

export interface JobFilter {
  status?: JobStatus;
  type?: JobType;
  createdBy?: string;
}

const ACTIVE_STATUSES = new Set<JobStatus>(['queued', 'running', 'needs_input', 'paused_quota']);
const RESUMABLE_STATUSES = new Set<JobStatus>(['needs_input', 'paused_quota']);

export function decideEnqueueAction(
  existing: { exists: false } | { exists: true; status: JobStatus },
  canOverwriteFinished: boolean,
): 'create' | 'overwrite' | 'exists' {
  if (!existing.exists) return 'create';
  if (ACTIVE_STATUSES.has(existing.status)) return 'exists';
  return canOverwriteFinished ? 'overwrite' : 'exists';
}

export function decideResumeOrEnqueueAction(
  existing: { exists: false } | { exists: true; status: JobStatus },
): 'create' | 'resume' | 'already_active' {
  if (!existing.exists) return 'create';
  if (RESUMABLE_STATUSES.has(existing.status)) return 'resume';
  if (ACTIVE_STATUSES.has(existing.status)) return 'already_active';
  return 'create';
}

export async function enqueueOrResume<T extends JobType>(
  type: T,
  payload: PayloadOf<T>,
  opts: { id: string; priority?: number; isOwner?: boolean; maxAttempts?: number },
): Promise<'created' | 'resumed' | 'already_active'> {
  const db = getFirestoreDb();
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) throw new Error('Not authenticated');

  const ref = doc(db, 'jobs', opts.id);
  const now = new Date().toISOString();
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists()
      ? ({ exists: true, status: (snap.data() as JobView).status } as const)
      : ({ exists: false } as const);
    const action = decideResumeOrEnqueueAction(existing);
    if (action === 'already_active') return 'already_active';
    if (action === 'resume') {
      tx.update(ref, { status: 'queued', runAfter: now });
      return 'resumed';
    }
    if (snap.exists()) {
      tx.update(ref, { status: 'queued', payload, attempts: 0, runAfter: now });
      return 'created';
    }
    tx.set(ref, {
      type,
      payload,
      status: 'queued',
      priority: opts.priority ?? 5,
      attempts: 0,
      maxAttempts: opts.maxAttempts ?? 3,
      runAfter: now,
      createdBy: uid,
      createdAt: now,
    });
    return 'created';
  });
}

export async function enqueue<T extends JobType>(
  type: T,
  payload: PayloadOf<T>,
  opts: { id?: string; priority?: number; isOwner?: boolean; maxAttempts?: number } = {},
): Promise<'created' | 'exists'> {
  const db = getFirestoreDb();
  const uid = getFirebaseAuth().currentUser?.uid;
  if (!uid) throw new Error('Not authenticated');

  const id = opts.id ?? `${type}:${crypto.randomUUID()}`;
  const ref = doc(db, 'jobs', id);
  const now = new Date().toISOString();
  const payloadDoc = {
    type,
    payload,
    status: 'queued',
    priority: opts.priority ?? 5,
    attempts: 0,
    maxAttempts: opts.maxAttempts ?? 3,
    runAfter: now,
    createdBy: uid,
    createdAt: now,
  };

  if (!(opts.isOwner ?? true)) {
    try {
      await setDoc(ref, payloadDoc);
      return 'created';
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'permission-denied' || code === 'already-exists') {
        return 'exists';
      }
      throw err;
    }
  }

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const existing = snap.exists()
      ? ({ exists: true, status: (snap.data() as JobView).status } as const)
      : ({ exists: false } as const);
    const action = decideEnqueueAction(existing, true);
    if (action === 'exists') return 'exists';
    if (action === 'overwrite') {
      tx.update(ref, { status: 'queued', payload, attempts: 0, runAfter: now });
      return 'created';
    }

    tx.set(ref, payloadDoc);
    return 'created';
  });
}

export function watchJobs(filter: JobFilter, cb: (jobs: JobView[]) => void): Unsubscribe {
  const constraints: QueryConstraint[] = [];
  if (filter.createdBy) constraints.push(where('createdBy', '==', filter.createdBy));
  if (filter.type) constraints.push(where('type', '==', filter.type));
  if (filter.status) constraints.push(where('status', '==', filter.status));
  constraints.push(orderBy('createdAt', 'desc'), limit(100));

  const q = query(collection(getFirestoreDb(), 'jobs'), ...constraints);
  return onSnapshot(q, (snap) => {
    cb(snap.docs.map((d) => ({ ...(d.data() as Omit<JobView, 'id'>), id: d.id })));
  });
}

export async function cancelJob(id: string): Promise<void> {
  await updateDoc(doc(getFirestoreDb(), 'jobs', id), { status: 'cancelled' });
}

export async function resumeJob(id: string, patch?: { engine?: 'ollama' }): Promise<void> {
  const ref = doc(getFirestoreDb(), 'jobs', id);
  const db = getFirestoreDb();
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    const data = snap.data() as JobView;
    const nextPayload = patch?.engine ? { ...(data.payload as object), engine: patch.engine } : data.payload;
    tx.update(ref, { status: 'queued', payload: nextPayload, runAfter: new Date().toISOString() });
  });
}

export async function retryJob(id: string): Promise<void> {
  await updateDoc(doc(getFirestoreDb(), 'jobs', id), {
    status: 'queued',
    attempts: 0,
    runAfter: new Date().toISOString(),
  });
}
