import os from 'node:os';
import { getAdminDb } from '../data/firestore.js';
import { getDriveFolders } from '../data/stories.js';
import { registerHandler, type Handler } from '../runner/handlers.js';
import type { DriveClient } from '../storage/drive.js';

const DAY_MS = 24 * 60 * 60 * 1000;

async function deleteOlderThan(
  colPath: string,
  field: string,
  cutoffIso: string,
  statuses?: string[],
): Promise<number> {
  const db = getAdminDb();
  const snap = await db.collection(colPath).get();
  let deleted = 0;
  for (const d of snap.docs) {
    const data = d.data();
    const ts = data[field] as string | undefined;
    if (!ts || ts >= cutoffIso) continue;
    if (statuses && !statuses.includes(String(data.status ?? ''))) continue;
    await d.ref.delete();
    deleted += 1;
  }
  return deleted;
}

export function createMaintenanceHandlers(
  drive: DriveClient,
  opts: { workerId?: string; nowMs?: () => number } = {},
) {
  const maintenance: Handler<'maintenance'> = async (_job, ctx) => {
    const db = getAdminDb();
    const nowMs = opts.nowMs ? opts.nowMs() : Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const cut30d = new Date(nowMs - 30 * DAY_MS).toISOString();
    const cut90d = new Date(nowMs - 90 * DAY_MS).toISOString();
    const cut365d = new Date(nowMs - 365 * DAY_MS).toISOString();

    const deletedDoneJobs = await deleteOlderThan('jobs', 'createdAt', cut30d, ['done', 'cancelled']);
    const deletedFailedJobs = await deleteOlderThan('jobs', 'createdAt', cut90d, ['failed']);
    const deletedAiCalls = await deleteOlderThan('aiCalls', 'at', cut90d);
    const deletedAudit = await deleteOlderThan('auditLog', 'at', cut365d);

    // SEC-32: Drive permissions audit against active members
    const membersSnap = await db.collection('members').get();
    const allowedEmails = new Set(
      membersSnap.docs
        .filter((d) => d.data().status === 'active')
        .map((d) => String(d.data().email ?? d.id).toLowerCase()),
    );

    const folders = await getDriveFolders();
    const perms = [
      ...(await drive.listPermissions(folders.root)),
      ...(await drive.listPermissions(folders.library)),
    ];
    const unexpectedSet = new Set<string>();
    for (const p of perms) {
      if (p.role === 'owner') continue;
      if (p.type === 'anyone') {
        unexpectedSet.add('anyone-link');
        continue;
      }
      if (p.emailAddress && !allowedEmails.has(p.emailAddress.toLowerCase())) {
        unexpectedSet.add(p.emailAddress.toLowerCase());
      }
    }
    const unexpected = [...unexpectedSet];

    if (unexpected.length > 0) {
      ctx.log.warn({ unexpected }, 'Unexpected Drive permissions detected (SEC-32)');
      await db.collection('auditLog').add({
        at: nowIso,
        actorUid: 'worker',
        action: 'drive_permission_anomaly',
        target: folders.library,
        detail: { unexpected },
      });
    }

    const storageQuota = await drive.storageQuota();
    const workerId = opts.workerId ?? process.env.WORKER_ID ?? os.hostname();
    await db.doc(`workers/${workerId}`).set(
      {
        id: workerId,
        storageQuota,
        unexpectedDrivePerms: unexpected.length,
      },
      { merge: true },
    );

    await ctx.progress(1, 1);
    return {
      status: 'done',
      result: {
        deletedJobs: deletedDoneJobs + deletedFailedJobs,
        deletedAiCalls,
        deletedAudit,
        unexpectedDrivePerms: unexpected.length,
        storageQuota,
      },
    };
  };

  return { maintenance };
}

export function registerMaintenanceHandlers(drive: DriveClient): void {
  const h = createMaintenanceHandlers(drive);
  registerHandler('maintenance', h.maintenance);
}
