import { WorkerSchema, type WorkerStatus } from '@novelverse/shared';
import { getAdminDb } from './firestore.js';

export async function writeHeartbeat(status: WorkerStatus): Promise<void> {
  const valid = WorkerSchema.parse(status);
  await getAdminDb().doc(`workers/${valid.id}`).set(valid, { merge: true });
}

export async function getWorkers(): Promise<WorkerStatus[]> {
  const snap = await getAdminDb().collection('workers').get();
  return snap.docs
    .map((d) => WorkerSchema.safeParse(d.data()))
    .filter((r) => r.success)
    .map((r) => r.data);
}
