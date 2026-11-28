import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JobsPanel } from './JobsPage.js';
import { WorkerBadge } from './WorkerBadge.js';

afterEach(() => {
  cleanup();
});

describe('Owner Jobs & Laptop Status (T1.9)', () => {
  it('shows Laptop offline when lastSeenAt is older than 3 minutes (AC-11.1)', () => {
    const nowMs = Date.parse('2026-11-27T12:05:00.000Z');
    render(
      <WorkerBadge
        workers={[
          {
            id: 'laptop-1',
            lastSeenAt: '2026-11-27T12:01:00.000Z', // 4 minutes ago
            version: '0.1.0',
            gpuOk: true,
            charging: true,
            queueDepth: 0,
          },
        ]}
        nowMs={nowMs}
      />,
    );
    expect(screen.getByText('Laptop offline')).toBeInTheDocument();
  });

  it('displays failed job details and triggers retry (AC-11.2)', () => {
    const onRetry = vi.fn(async () => undefined);
    render(
      <JobsPanel
        jobs={[
          {
            id: 'job-fail-1',
            type: 'import',
            payload: { url: 'https://example.com' },
            status: 'failed',
            priority: 1,
            attempts: 3,
            maxAttempts: 3,
            runAfter: '2026-11-27T00:00:00.000Z',
            error: { code: 'SOURCE_BLOCKED', message: 'HTTP 403' },
            createdBy: 'owner-uid',
            createdAt: '2026-11-27T00:00:00.000Z',
          },
        ]}
        onCancel={vi.fn(async () => undefined)}
        onRetry={onRetry}
        onResume={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText(/SOURCE_BLOCKED/)).toBeInTheDocument();
    expect(screen.getByText(/HTTP 403/)).toBeInTheDocument();
    expect(screen.getByText(/3\/3/)).toBeInTheDocument();

    screen.getByRole('button', { name: 'Chạy lại' }).click();
    expect(onRetry).toHaveBeenCalledWith('job-fail-1');
  });
});
