import { useEffect, useState } from 'react';
import type { AiUsageDaily, WorkerStatus } from '@novelverse/shared';
import { enqueue, watchJobs, type JobView } from '../../data/jobs.js';
import { getSettingsAi } from '../../data/settings.js';
import { getTodayAiUsage } from '../../data/usage.js';
import { isWorkerOnline, watchWorkers } from '../../data/workers.js';

export type SignalLevel = 'ok' | 'warn' | 'danger';

export interface MonitorSignal {
  key: string;
  label: string;
  value: string;
  level: SignalLevel;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function computeMonitorSignals(params: {
  workers: WorkerStatus[];
  jobs: JobView[];
  aiUsage: AiUsageDaily | null;
  dailyTokenBudget: number;
  nowMs?: number;
}): MonitorSignal[] {
  const nowMs = params.nowMs ?? Date.now();
  const sortedWorkers = [...params.workers].sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt));
  const primary = sortedWorkers[0];

  const anyOnline = sortedWorkers.some((w) => isWorkerOnline(w, nowMs));
  const workerSignal: MonitorSignal = {
    key: 'worker',
    label: 'Worker Laptop',
    value: primary
      ? anyOnline
        ? `Online (${primary.id})`
        : `Offline > 3 phút (${primary.id})`
      : 'Chưa có worker heartbeat',
    level: anyOnline ? 'ok' : 'danger',
  };

  const failed24h = params.jobs.filter((j) => {
    if (j.status !== 'failed') return false;
    const ts = Date.parse(j.finishedAt ?? j.createdAt);
    return !Number.isNaN(ts) && nowMs - ts <= DAY_MS;
  }).length;
  const failedSignal: MonitorSignal = {
    key: 'failedJobs',
    label: 'Jobs thất bại (24h)',
    value: `${failed24h}`,
    level: failed24h >= 1 ? 'danger' : 'ok',
  };

  const used = params.aiUsage?.totalTokens ?? 0;
  const budget = Math.max(1, params.dailyTokenBudget);
  const aiPct = Math.round((used / budget) * 100);
  const aiSignal: MonitorSignal = {
    key: 'aiUsage',
    label: 'Ngân sách AI hôm nay',
    value: `${used.toLocaleString('vi-VN')} / ${budget.toLocaleString('vi-VN')} (${aiPct}%)`,
    level: aiPct >= 100 ? 'danger' : aiPct >= 80 ? 'warn' : 'ok',
  };

  const quota = sortedWorkers.find((w) => w.storageQuota)?.storageQuota;
  const drivePct =
    quota && quota.limitBytes > 0 ? Math.round((quota.usageBytes / quota.limitBytes) * 100) : 0;
  const driveSignal: MonitorSignal = {
    key: 'driveQuota',
    label: 'Dung lượng Google Drive',
    value: quota
      ? `${(quota.usageBytes / 1e9).toFixed(2)} / ${(quota.limitBytes / 1e9).toFixed(2)} GB (${drivePct}%)`
      : 'Chưa đo (chạy Bảo trì)',
    level: drivePct >= 80 ? 'warn' : 'ok',
  };

  const lastBackupAt = sortedWorkers.find((w) => w.lastBackupAt)?.lastBackupAt;
  const backupAgeDays = lastBackupAt ? (nowMs - Date.parse(lastBackupAt)) / DAY_MS : Infinity;
  const backupSignal: MonitorSignal = {
    key: 'backup',
    label: 'Backup gần nhất',
    value: lastBackupAt ? `${backupAgeDays.toFixed(1)} ngày trước` : 'Chưa có backup',
    level: backupAgeDays > 8 ? 'danger' : 'ok',
  };

  const unexpectedPerms = sortedWorkers.reduce(
    (max, w) => Math.max(max, w.unexpectedDrivePerms ?? 0),
    0,
  );
  const permsSignal: MonitorSignal = {
    key: 'drivePerms',
    label: 'Kiểm tra quyền Drive (SEC-32)',
    value: unexpectedPerms > 0 ? `${unexpectedPerms} quyền bất thường` : 'Hợp lệ',
    level: unexpectedPerms > 0 ? 'danger' : 'ok',
  };

  return [workerSignal, failedSignal, aiSignal, driveSignal, backupSignal, permsSignal];
}

const LEVEL_COLOR: Record<SignalLevel, string> = {
  ok: 'var(--nv-ok)',
  warn: 'var(--nv-warn)',
  danger: 'var(--nv-danger)',
};

export function MonitorPage() {
  const [workers, setWorkers] = useState<WorkerStatus[]>([]);
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [aiUsage, setAiUsage] = useState<AiUsageDaily | null>(null);
  const [budget, setBudget] = useState(250_000);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    const u1 = watchWorkers(setWorkers);
    const u2 = watchJobs({}, setJobs);
    void Promise.all([getTodayAiUsage(), getSettingsAi()]).then(([u, s]) => {
      setAiUsage(u);
      setBudget(s.dailyTokenBudget);
    });
    return () => {
      u1();
      u2();
    };
  }, []);

  const signals = computeMonitorSignals({
    workers,
    jobs,
    aiUsage,
    dailyTokenBudget: budget,
  });

  return (
    <section className="nv-card" style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h1>Giám sát hệ thống</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className="nv-btn nv-btn-primary"
            onClick={() => void enqueue('backup', {}).then(() => setMsg('Đã tạo job Backup.'))}
          >
            Backup ngay
          </button>
          <button
            type="button"
            className="nv-btn"
            onClick={() => void enqueue('maintenance', {}).then(() => setMsg('Đã tạo job Bảo trì & Audit Drive.'))}
          >
            Bảo trì & Audit Drive
          </button>
        </div>
      </div>

      {msg && <div style={{ fontSize: 13, color: 'var(--nv-muted)' }}>{msg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        {signals.map((s) => (
          <div
            key={s.key}
            style={{
              border: `1px solid ${LEVEL_COLOR[s.level]}`,
              borderRadius: 8,
              padding: 12,
              display: 'grid',
              gap: 4,
            }}
          >
            <span style={{ fontSize: 13, color: 'var(--nv-muted)' }}>{s.label}</span>
            <strong style={{ color: LEVEL_COLOR[s.level] }}>{s.value}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}
