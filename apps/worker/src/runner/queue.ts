import os from 'node:os';
import type { DestinationStream } from 'pino';
import { PayloadSchemas, type JobType } from '@novelverse/shared';
import {
  claimNextJob,
  completeJob,
  failOrRetryJob,
  isJobCancelled,
  isJobOwnerAuthorized,
  reclaimExpiredLeases,
  renewJobLease,
  saveJobCheckpoint,
  updateJobProgress,
} from '../data/jobs.js';
import { createLogger, createSharedWorkerLogger, jobLogger, pruneOldLogs, type AppLogger } from '../log.js';
import { isCharging } from '../tts/charging.js';
import { VieNeuProvider } from '../tts/vieneu.js';
import { getHandler, JobError, type JobContext, type TypedJob } from './handlers.js';
import { startHeartbeat } from './heartbeat.js';

export { reclaimExpiredLeases };

export interface ProcessOpts {
  only?: JobType[];
  noGpu?: boolean;
  now?: () => number;
  logDestination?: DestinationStream;
  baseLog?: AppLogger;
  onJobActive?: (jobId: string | undefined) => void;
}

export async function processNextJob(workerId: string, opts: ProcessOpts = {}): Promise<boolean> {
  const nowMs = opts.now?.() ?? Date.now();
  const job = await claimNextJob(workerId, {
    only: opts.only,
    noGpu: opts.noGpu,
    nowMs,
  });
  if (!job) return false;

  opts.onJobActive?.(job.id);
  const baseLog = opts.baseLog ?? createLogger(opts.logDestination);
  const log = jobLogger(baseLog, job.id, job.type);

  const controller = new AbortController();
  const leaseTimer = setInterval(() => {
    void renewJobLease(job.id, workerId).catch(() => undefined);
  }, 60_000);

  const ctx: JobContext = {
    log,
    signal: controller.signal,
    progress: (done, total, note) => updateJobProgress(job.id, { done, total, ...(note ? { note } : {}) }),
    checkpoint: (c) => saveJobCheckpoint(job.id, c),
    isCancelled: () => isJobCancelled(job.id),
  };

  try {
    if (job.type !== 'tts') {
      const okOwner = await isJobOwnerAuthorized(job.createdBy, log);
      if (!okOwner) {
        await failOrRetryJob(job, 'FORBIDDEN', 'Only Owner may create this job type', nowMs);
        return true;
      }
    }

    const schema = PayloadSchemas[job.type];
    const parsed = schema.safeParse(job.payload);
    if (!parsed.success) {
      await failOrRetryJob(job, 'INVALID_PAYLOAD', parsed.error.message, nowMs);
      return true;
    }

    const handler = getHandler(job.type);
    if (!handler) {
      await failOrRetryJob(job, 'TRANSIENT', `No handler registered for ${job.type}`, nowMs);
      return true;
    }

    const typedJob = { ...job, payload: parsed.data } as TypedJob<JobType>;
    const outcome = await handler(typedJob, ctx);
    await completeJob(job.id, outcome, nowMs);
  } catch (err) {
    if (err instanceof JobError) {
      log.error({ code: err.code }, err.message);
      await failOrRetryJob(job, err.code, err.message, nowMs);
    } else {
      const msg = err instanceof Error ? err.message : 'Unexpected worker error';
      log.error({ err: msg }, 'Unhandled job error');
      await failOrRetryJob(job, 'TRANSIENT', msg, nowMs);
    }
  } finally {
    opts.onJobActive?.(undefined);
    controller.abort();
    clearInterval(leaseTimer);
  }
  return true;
}

export async function runWorker(opts: {
  only?: JobType[];
  noGpu?: boolean;
  pollMs?: number;
  signal?: AbortSignal;
}): Promise<void> {
  const workerId = `${os.hostname()}-${process.pid}`;
  let currentJobId: string | undefined;

  pruneOldLogs();
  await reclaimExpiredLeases();

  const gpuProbe = new VieNeuProvider('gpu');
  const stopHeartbeat = startHeartbeat({
    workerId,
    version: '0.1.0',
    getCurrentJobId: () => currentJobId,
    checkGpu: async () => {
      const chg = await isCharging();
      if (opts.noGpu) return { gpuOk: false, charging: chg };
      const h = await gpuProbe.health();
      return { gpuOk: h.ok, charging: chg };
    },
  });

  const sharedLogs = createSharedWorkerLogger();
  const reclaimTimer = setInterval(() => {
    void reclaimExpiredLeases().catch(() => undefined);
  }, 5 * 60 * 1000);

  const pollMs = opts.pollMs ?? 3000;
  try {
    while (!opts.signal?.aborted) {
      let didWork = false;
      try {
        didWork = await processNextJob(workerId, {
          only: opts.only,
          noGpu: opts.noGpu,
          baseLog: sharedLogs.getLogger(),
          onJobActive: (id) => {
            currentJobId = id;
          },
        });
      } catch (err) {
        sharedLogs.getLogger().warn(
          { err: err instanceof Error ? err.message : String(err) },
          'Worker poll failed; retrying after backoff',
        );
      }
      if (!didWork) {
        await new Promise((r) => setTimeout(r, pollMs));
      }
    }
  } finally {
    clearInterval(reclaimTimer);
    stopHeartbeat();
    sharedLogs.close();
  }
}
