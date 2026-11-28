import { useEffect, useState } from 'react';
import type { JobStatus, JobType } from '@novelverse/shared';
import { cancelJob, resumeJob, retryJob, watchJobs, type JobView } from '../../data/jobs.js';

interface JobsPanelProps {
  jobs: JobView[];
  onCancel: (id: string) => Promise<void>;
  onRetry: (id: string) => Promise<void>;
  onResume: (id: string) => Promise<void>;
}

export function JobsPanel({ jobs, onCancel, onRetry, onResume }: JobsPanelProps) {
  const [statusFilter, setStatusFilter] = useState<JobStatus | ''>('');
  const [typeFilter, setTypeFilter] = useState<JobType | ''>('');

  const filtered = jobs.filter(
    (j) => (!statusFilter || j.status === statusFilter) && (!typeFilter || j.type === typeFilter),
  );

  return (
    <section className="nv-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <h1 style={{ margin: 0 }}>Bảng việc</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <select
            aria-label="Lọc trạng thái"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as JobStatus | '')}
          >
            <option value="">Mọi trạng thái</option>
            <option value="queued">queued</option>
            <option value="running">running</option>
            <option value="done">done</option>
            <option value="failed">failed</option>
            <option value="needs_input">needs_input</option>
            <option value="paused_quota">paused_quota</option>
            <option value="cancelled">cancelled</option>
          </select>
          <select
            aria-label="Lọc loại"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as JobType | '')}
          >
            <option value="">Mọi loại job</option>
            <option value="share_library">share_library</option>
            <option value="unshare_library">unshare_library</option>
            <option value="list_inbox">list_inbox</option>
            <option value="upload_import">upload_import</option>
            <option value="import">import</option>
            <option value="tts">tts</option>
          </select>
        </div>
      </div>

      {filtered.length === 0 ? (
        <p style={{ color: 'var(--nv-ink-muted)' }}>Chưa có job nào.</p>
      ) : (
        <div style={{ display: 'grid', gap: 10 }}>
          {filtered.map((job) => (
            <div key={job.id} style={{ padding: 12, border: '1px solid var(--nv-border)', borderRadius: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                <strong>
                  {job.type} · {job.id}
                </strong>
                <span>
                  {job.status} ({job.attempts}/{job.maxAttempts})
                </span>
              </div>
              {job.progress && (
                <div style={{ fontSize: 13, color: 'var(--nv-ink-muted)' }}>
                  Tiến độ: {job.progress.done}/{job.progress.total} {job.progress.note ?? ''}
                </div>
              )}
              {job.error && (
                <div className="nv-notice nv-notice-danger" style={{ marginTop: 8 }}>
                  <strong>{job.error.code}</strong>: {job.error.message}
                </div>
              )}
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                {job.status === 'failed' && (
                  <button type="button" className="nv-btn nv-btn-primary" onClick={() => void onRetry(job.id)}>
                    Chạy lại
                  </button>
                )}
                {(job.status === 'needs_input' || job.status === 'paused_quota') && (
                  <button type="button" className="nv-btn nv-btn-primary" onClick={() => void onResume(job.id)}>
                    Tiếp tục
                  </button>
                )}
                {(['queued', 'running', 'needs_input', 'paused_quota'] as JobStatus[]).includes(job.status) && (
                  <button type="button" className="nv-btn" onClick={() => void onCancel(job.id)}>
                    Hủy
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function JobsPage() {
  const [jobs, setJobs] = useState<JobView[]>([]);
  useEffect(() => watchJobs({}, setJobs), []);

  return (
    <JobsPanel
      jobs={jobs}
      onCancel={cancelJob}
      onRetry={retryJob}
      onResume={(id) => resumeJob(id)}
    />
  );
}
