import { collection, onSnapshot } from 'firebase/firestore';
import { WorkerSchema, type WorkerStatus } from '@novelverse/shared';
import type { Unsubscribe } from './auth.js';
import { getFirestoreDb } from './firebase.js';

const OFFLINE_THRESHOLD_MS = 3 * 60 * 1000;

export function isWorkerOnline(worker: WorkerStatus, nowMs = Date.now()): boolean {
  const seenMs = Date.parse(worker.lastSeenAt);
  if (Number.isNaN(seenMs)) return false;
  return nowMs - seenMs <= OFFLINE_THRESHOLD_MS;
}

export function watchWorkers(cb: (workers: WorkerStatus[]) => void): Unsubscribe {
  return onSnapshot(collection(getFirestoreDb(), 'workers'), (snap) => {
    const list = snap.docs
      .map((d) => WorkerSchema.safeParse({ ...d.data(), id: d.id }))
      .filter((r) => r.success)
      .map((r) => r.data);
    cb(list);
  });
}
