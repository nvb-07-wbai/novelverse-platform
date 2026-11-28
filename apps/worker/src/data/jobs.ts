import { FieldValue } from 'firebase-admin/firestore';
import type { ErrorCode, JobStatus, JobType } from '@novelverse/shared';
import { RETRY_BACKOFF_MIN, isPermanent } from '@novelverse/shared';
import type { AppLogger } from '../log.js';
import { getAdminDb } from './firestore.js';
import { isOwnerUid } from './members.js';

export interface JobRecord<T extends JobType = JobType> {
  id: string;
  type: T;
  payload: unknown;
  status: JobStatus;
  priority: number;
  attempts: number;
  maxAttempts: number;
  runAfter: string;
  leaseUntil?: string;
  workerId?: string;
  checkpoint?: unknown;
  progress?: { done: number; total: number; note?: string };
  result?: unknown;
  error?: { code: ErrorCode; message: string };
  createdBy: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
}

const DEFAULT_LEASE_MS = 10 * 60 * 1000;

export async function createJobDoc(input: {
  id: string;
  type: JobType;
  payload: unknown;
  priority: number;
  runAfter: string;
  createdBy: string;
  maxAttempts?: number;
}): Promise<void> {
  const db = getAdminDb();
  await db.doc(`jobs/${input.id}`).set({
    id: input.id,
    type: input.type,
    payload: input.payload,
    status: 'queued',
    priority: input.priority,
    attempts: 0,
    maxAttempts: input.maxAttempts ?? 3,
    runAfter: input.runAfter,
    createdBy: input.createdBy,
    createdAt: new Date().toISOString(),
  });
}

export async function createJobIfNotActive(
  input: {
    id: string;
    type: JobType;
    payload: unknown;
    priority: number;
    runAfter: string;
    createdBy: string;
    maxAttempts?: number;
  },
  canOverwriteFinished = true,
): Promise<'created' | 'exists'> {
  const db = getAdminDb();
  const ref = db.doc(`jobs/${input.id}`);
  const activeStatuses = new Set<JobStatus>(['queued', 'running', 'needs_input', 'paused_quota']);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      const status = (snap.data() as JobRecord).status;
      if (activeStatuses.has(status) || !canOverwriteFinished) return 'exists';
    }
    tx.set(ref, {
      id: input.id,
      type: input.type,
      payload: input.payload,
      status: 'queued',
      priority: input.priority,
      attempts: 0,
      maxAttempts: input.maxAttempts ?? 3,
      runAfter: input.runAfter,
      createdBy: input.createdBy,
      createdAt: new Date().toISOString(),
    });
    return 'created';
  });
}

export async function getJobDoc(id: string): Promise<JobRecord | null> {
  const snap = await getAdminDb().doc(`jobs/${id}`).get();
  return snap.exists ? (snap.data() as JobRecord) : null;
}

export async function clearJobsForTests(): Promise<void> {
  const db = getAdminDb();
  const snap = await db.collection('jobs').get();
  const batch = db.batch();
  for (const doc of snap.docs) {
    batch.delete(doc.ref);
  }
  await batch.commit();
}

export async function claimNextJob(
  workerId: string,
  opts: { only?: JobType[]; noGpu?: boolean; nowMs?: number; leaseMs?: number } = {},
): Promise<JobRecord | null> {
  const db = getAdminDb();
  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const leaseIso = new Date(nowMs + (opts.leaseMs ?? DEFAULT_LEASE_MS)).toISOString();

  const pageSize = 20;
  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;

  while (true) {
    let q = db
      .collection('jobs')
      .where('status', '==', 'queued')
      .orderBy('priority', 'asc')
      .orderBy('createdAt', 'asc')
      .limit(pageSize);
    if (lastDoc) q = q.startAfter(lastDoc);

    const snap = await q.get();
    if (snap.empty) return null;

    const candidates = snap.docs
      .map((d) => d.data() as JobRecord)
      .filter((job) => {
        if (job.runAfter > nowIso) return false;
        if (opts.only && !opts.only.includes(job.type)) return false;
        if (opts.noGpu && job.type === 'tts') return false;
        return true;
      });

    for (const candidate of candidates) {
      const ref = db.doc(`jobs/${candidate.id}`);
      const claimed = await db.runTransaction(async (tx) => {
        const fresh = await tx.get(ref);
        if (!fresh.exists) return null;
        const data = fresh.data() as JobRecord;
        if (data.status !== 'queued' || data.runAfter > nowIso) return null;
        // Clear stale execution fields when starting a fresh run of a previously finished/failed/cancelled job (F-1)
        const isFreshRequeue =
          data.attempts === 0 &&
          (Boolean(data.finishedAt) ||
            (data.error != null && data.error.code !== 'QUOTA_GEMINI') ||
            typeof data.leaseUntil === 'string');
        const patch = {
          status: 'running' as const,
          workerId,
          leaseUntil: leaseIso,
          startedAt: isFreshRequeue ? nowIso : (data.startedAt ?? nowIso),
        };
        if (isFreshRequeue) {
          tx.update(ref, {
            ...patch,
            error: FieldValue.delete(),
            checkpoint: FieldValue.delete(),
            result: FieldValue.delete(),
            finishedAt: FieldValue.delete(),
            progress: FieldValue.delete(),
          });
          const cleaned: JobRecord = { ...data, ...patch };
          delete cleaned.error;
          delete cleaned.checkpoint;
          delete cleaned.result;
          delete cleaned.finishedAt;
          delete cleaned.progress;
          return cleaned;
        }
        tx.update(ref, patch);
        return { ...data, ...patch };
      });
      if (claimed) return claimed;
    }

    if (snap.docs.length < pageSize) return null;
    lastDoc = snap.docs.at(-1);
  }
}

export async function renewJobLease(jobId: string, workerId: string, leaseMs = DEFAULT_LEASE_MS): Promise<void> {
  const db = getAdminDb();
  const leaseUntil = new Date(Date.now() + leaseMs).toISOString();
  await db.doc(`jobs/${jobId}`).update({ leaseUntil, workerId });
}

export async function reclaimExpiredLeases(nowMs = Date.now()): Promise<number> {
  const db = getAdminDb();
  const nowIso = new Date(nowMs).toISOString();
  const snap = await db.collection('jobs').where('status', '==', 'running').get();
  let count = 0;

  for (const docSnap of snap.docs) {
    const job = docSnap.data() as JobRecord;
    if (job.leaseUntil && job.leaseUntil < nowIso) {
      await docSnap.ref.update({ status: 'queued', workerId: null, leaseUntil: null });
      count += 1;
    }
  }
  return count;
}

export async function isJobOwnerAuthorized(uid: string, log?: AppLogger): Promise<boolean> {
  return isOwnerUid(uid, log);
}

export async function updateJobProgress(
  jobId: string,
  progress: { done: number; total: number; note?: string },
): Promise<void> {
  await getAdminDb().doc(`jobs/${jobId}`).update({ progress });
}

export async function saveJobCheckpoint(jobId: string, checkpoint: unknown): Promise<void> {
  await getAdminDb().doc(`jobs/${jobId}`).update({ checkpoint });
}

export async function isJobCancelled(jobId: string): Promise<boolean> {
  const snap = await getAdminDb().doc(`jobs/${jobId}`).get();
  if (!snap.exists) return true;
  return (snap.data() as JobRecord).status === 'cancelled';
}

export async function completeJob(
  jobId: string,
  outcome: { status: 'done'; result?: unknown } | { status: 'needs_input'; question: string } | { status: 'paused_quota' },
  nowMs = Date.now(),
): Promise<void> {
  const db = getAdminDb();
  const ref = db.doc(`jobs/${jobId}`);
  const snap = await ref.get();
  if (snap.exists && (snap.data() as JobRecord).status === 'cancelled') return;

  const nowIso = new Date(nowMs).toISOString();
  if (outcome.status === 'done') {
    await ref.update({
      status: 'done',
      result: outcome.result ?? null,
      finishedAt: nowIso,
      leaseUntil: null,
    });
  } else if (outcome.status === 'needs_input') {
    await ref.update({
      status: 'needs_input',
      result: { question: outcome.question },
      leaseUntil: null,
    });
  } else {
    await ref.update({ status: 'paused_quota', leaseUntil: null });
  }
}

export async function failOrRetryJob(
  job: JobRecord,
  code: ErrorCode,
  message: string,
  nowMs = Date.now(),
): Promise<void> {
  const db = getAdminDb();
  const ref = db.doc(`jobs/${job.id}`);

  if (code === 'QUOTA_GEMINI') {
    await ref.update({ status: 'paused_quota', error: { code, message }, leaseUntil: null });
    return;
  }

  const nextAttempts = job.attempts + 1;
  if (isPermanent(code) || nextAttempts >= job.maxAttempts) {
    await ref.update({
      status: 'failed',
      attempts: nextAttempts,
      error: { code, message },
      finishedAt: new Date(nowMs).toISOString(),
      leaseUntil: null,
    });
    return;
  }

  const backoffMin = RETRY_BACKOFF_MIN[Math.min(job.attempts, RETRY_BACKOFF_MIN.length - 1)] ?? 30;
  const runAfter = new Date(nowMs + backoffMin * 60 * 1000).toISOString();
  await ref.update({
    status: 'queued',
    attempts: nextAttempts,
    runAfter,
    error: { code, message },
    leaseUntil: null,
    workerId: null,
  });
}

export async function countQueuedJobs(): Promise<number> {
  const snap = await getAdminDb().collection('jobs').where('status', '==', 'queued').count().get();
  return snap.data().count;
}
