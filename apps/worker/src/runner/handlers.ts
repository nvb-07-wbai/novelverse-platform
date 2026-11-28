import type { ErrorCode, JobType, PayloadOf } from '@novelverse/shared';
import type { JobRecord } from '../data/jobs.js';
import type { AppLogger } from '../log.js';

export type HandlerResult =
  | { status: 'done'; result?: unknown }
  | { status: 'needs_input'; question: string }
  | { status: 'paused_quota' };

export interface JobContext {
  log: AppLogger;
  progress(done: number, total: number, note?: string): Promise<void>;
  checkpoint<C>(c: C): Promise<void>;
  isCancelled(): Promise<boolean>;
  signal: AbortSignal;
}

export class JobError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, message: string) {
    super(message);
    this.name = 'JobError';
    this.code = code;
  }
}

export type TypedJob<T extends JobType> = Omit<JobRecord<T>, 'payload'> & { payload: PayloadOf<T> };
export type Handler<T extends JobType = JobType> = (job: TypedJob<T>, ctx: JobContext) => Promise<HandlerResult>;

const registry = new Map<JobType, Handler<JobType>>();

export function registerHandler<T extends JobType>(type: T, handler: Handler<T>): void {
  registry.set(type, handler as unknown as Handler<JobType>);
}

export function getHandler(type: JobType): Handler<JobType> | undefined {
  return registry.get(type);
}

export function clearHandlersForTests(): void {
  registry.clear();
}
