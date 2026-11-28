import { describe, expect, it } from 'vitest';
import { computeMonitorSignals } from './MonitorPage.js';

describe('MonitorPage health signals (T6.2, DEPLOYMENT_PLAN §7)', () => {
  const now = Date.parse('2026-11-28T12:00:00.000Z');

  it('flags danger/warn thresholds accurately', () => {
    const signals = computeMonitorSignals({
      nowMs: now,
      workers: [
        {
          id: 'laptop-1',
          lastSeenAt: '2026-11-28T11:50:00.000Z', // 10 min offline -> red
          version: '0.1.0',
          gpuOk: true,
          charging: true,
          queueDepth: 0,
          storageQuota: { limitBytes: 100, usageBytes: 85 }, // 85% -> warn
          lastBackupAt: '2026-11-18T12:00:00.000Z', // 10 days -> danger
          unexpectedDrivePerms: 2, // > 0 -> danger
        },
      ],
      jobs: [
        {
          id: 'j1',
          type: 'tts',
          payload: { storyId: 's1', chapterNo: 1 },
          status: 'failed',
          priority: 1,
          attempts: 3,
          maxAttempts: 3,
          runAfter: '2026-11-28T00:00:00.000Z',
          createdBy: 'u1',
          createdAt: '2026-11-28T10:00:00.000Z',
          finishedAt: '2026-11-28T10:05:00.000Z',
        },
      ],
      aiUsage: {
        date: '2026-11-28',
        byModel: {},
        byFeature: {},
        totalTokens: 210_000,
        totalCostUsd: 0.1,
      },
      dailyTokenBudget: 250_000, // 84% -> warn
    });

    const byKey = Object.fromEntries(signals.map((s) => [s.key, s]));
    expect(byKey.worker?.level).toBe('danger');
    expect(byKey.failedJobs?.level).toBe('danger');
    expect(byKey.aiUsage?.level).toBe('warn');
    expect(byKey.driveQuota?.level).toBe('warn');
    expect(byKey.backup?.level).toBe('danger');
    expect(byKey.drivePerms?.level).toBe('danger');
  });

  it('reports ok across all signals when healthy', () => {
    const signals = computeMonitorSignals({
      nowMs: now,
      workers: [
        {
          id: 'laptop-1',
          lastSeenAt: '2026-11-28T11:59:00.000Z',
          version: '0.1.0',
          gpuOk: true,
          charging: true,
          queueDepth: 0,
          storageQuota: { limitBytes: 100, usageBytes: 20 },
          lastBackupAt: '2026-11-27T12:00:00.000Z',
          unexpectedDrivePerms: 0,
        },
      ],
      jobs: [],
      aiUsage: { date: '2026-11-28', byModel: {}, byFeature: {}, totalTokens: 10_000, totalCostUsd: 0 },
      dailyTokenBudget: 250_000,
    });

    expect(signals.every((s) => s.level === 'ok')).toBe(true);
  });
});
