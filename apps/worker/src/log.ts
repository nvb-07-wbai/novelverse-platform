import fs from 'node:fs';
import path from 'node:path';
import pino, { type DestinationStream, type Logger } from 'pino';
import { saigonDate } from '@novelverse/shared';

export type AppLogger = Logger;

export function resolveLogsDir(): string {
  return process.env.NV_LOGS_DIR ?? path.resolve(import.meta.dirname, '../../../logs');
}

export function pruneOldLogs(logsDir = resolveLogsDir(), keepDays = 14, now = new Date()): void {
  if (!fs.existsSync(logsDir)) return;
  const cutoffMs = now.getTime() - keepDays * 24 * 60 * 60 * 1000;
  for (const name of fs.readdirSync(logsDir)) {
    const match = name.match(/^worker-(\d{4}-\d{2}-\d{2})\.jsonl$/);
    if (!match?.[1]) continue;
    const fileDateMs = Date.parse(`${match[1]}T00:00:00Z`);
    if (!Number.isNaN(fileDateMs) && fileDateMs < cutoffMs) {
      fs.rmSync(path.join(logsDir, name), { force: true });
    }
  }
}

export function createLogger(destination?: DestinationStream): AppLogger {
  if (destination) {
    return pino({ base: undefined }, destination);
  }
  const logsDir = resolveLogsDir();
  fs.mkdirSync(logsDir, { recursive: true });
  const filePath = path.join(logsDir, `worker-${saigonDate()}.jsonl`);
  const stream = pino.destination({ dest: filePath, sync: false });
  return pino({ base: undefined }, stream);
}

export interface SharedWorkerLogger {
  getLogger(): AppLogger;
  close(): void;
}

export function createSharedWorkerLogger(destination?: DestinationStream): SharedWorkerLogger {
  if (destination) {
    const fixed = pino({ base: undefined }, destination);
    return { getLogger: () => fixed, close: () => undefined };
  }
  let currentDate = '';
  let currentStream: ReturnType<typeof pino.destination> | null = null;
  let currentLogger: AppLogger | null = null;

  return {
    getLogger() {
      const today = saigonDate();
      if (!currentLogger || today !== currentDate) {
        currentStream?.end();
        const logsDir = resolveLogsDir();
        fs.mkdirSync(logsDir, { recursive: true });
        currentStream = pino.destination({ dest: path.join(logsDir, `worker-${today}.jsonl`), sync: false });
        currentLogger = pino({ base: undefined }, currentStream);
        currentDate = today;
      }
      return currentLogger;
    },
    close() {
      currentStream?.end();
      currentStream = null;
      currentLogger = null;
    },
  };
}

export function jobLogger(base: AppLogger, jobId: string, type: string): AppLogger {
  return base.child({ jobId, type });
}
