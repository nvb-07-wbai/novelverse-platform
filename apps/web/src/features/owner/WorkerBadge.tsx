import { useEffect, useState } from 'react';
import type { WorkerStatus } from '@novelverse/shared';
import { isWorkerOnline, watchWorkers } from '../../data/workers.js';

export function WorkerBadge({ workers, nowMs }: { workers: WorkerStatus[]; nowMs?: number }) {
  const online = workers.some((w) => isWorkerOnline(w, nowMs));
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        fontSize: 13,
        padding: '4px 10px',
        borderRadius: 999,
        border: '1px solid var(--nv-border)',
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: 8,
          height: 8,
          borderRadius: '50%',
          background: online ? 'var(--nv-ok)' : 'var(--nv-danger)',
        }}
      />
      {online ? 'Laptop online' : 'Laptop offline'}
    </span>
  );
}

export function LiveWorkerBadge() {
  const [workers, setWorkers] = useState<WorkerStatus[]>([]);
  useEffect(() => watchWorkers(setWorkers), []);
  return <WorkerBadge workers={workers} />;
}
