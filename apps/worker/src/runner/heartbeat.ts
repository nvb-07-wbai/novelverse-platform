import { countQueuedJobs } from '../data/jobs.js';
import { writeHeartbeat } from '../data/workers.js';

export interface HeartbeatOptions {
  workerId: string;
  version: string;
  intervalMs?: number;
  getCurrentJobId?: () => string | undefined;
  checkGpu?: () => Promise<{ gpuOk: boolean; charging: boolean }>;
}

export function startHeartbeat(opts: HeartbeatOptions): () => void {
  const intervalMs = opts.intervalMs ?? 60_000;

  const beat = async () => {
    try {
      const [queueDepth, hw] = await Promise.all([
        countQueuedJobs(),
        opts.checkGpu ? opts.checkGpu() : Promise.resolve({ gpuOk: false, charging: true }),
      ]);
      const currentJobId = opts.getCurrentJobId?.();
      await writeHeartbeat({
        id: opts.workerId,
        lastSeenAt: new Date().toISOString(),
        version: opts.version,
        gpuOk: hw.gpuOk,
        charging: hw.charging,
        ...(currentJobId ? { currentJobId } : {}),
        queueDepth,
      });
    } catch {
      // Heartbeat failure should not crash the worker loop
    }
  };

  void beat();
  const timer = setInterval(() => void beat(), intervalMs);
  return () => clearInterval(timer);
}
