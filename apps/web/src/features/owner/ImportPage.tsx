import { useEffect, useState, type FormEvent } from 'react';
import { matchSourceSite, SOURCE_SITES } from '@novelverse/shared';
import { enqueue, resumeJob, watchJobs, type JobView } from '../../data/jobs.js';

export function ImportPage() {
  const [url, setUrl] = useState('');
  const [mergeId, setMergeId] = useState('');
  const [jobs, setJobs] = useState<JobView[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => watchJobs({ type: 'import' }, setJobs), []);
  const matched = url.trim() ? matchSourceSite(url.trim()) : null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!matched) {
      setError('Tên miền này chưa có adapter hỗ trợ.');
      return;
    }
    await enqueue('import', {
      url: url.trim(),
      ...(mergeId.trim() ? { mergeIntoStoryId: mergeId.trim() } : {}),
    });
    setUrl('');
    setMergeId('');
  }

  return (
    <section className="nv-card">
      <h1 style={{ marginTop: 0 }}>Nhập truyện từ liên kết</h1>
      <p style={{ color: 'var(--nv-ink-muted)' }}>
        Nguồn hỗ trợ: {SOURCE_SITES.map((s) => `${s.name} (${s.domains[0]})`).join(', ')}.
      </p>
      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 10 }}>
        <input
          type="url"
          required
          placeholder="Dán URL trang truyện..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          style={{ padding: 8, borderRadius: 8, border: '1px solid var(--nv-border)' }}
        />
        {matched && <div className="nv-notice">Nhận diện nguồn: <strong>{matched.name}</strong> ({matched.language})</div>}
        <input
          type="text"
          placeholder="ID truyện để gộp (tuỳ chọn nếu trùng)"
          value={mergeId}
          onChange={(e) => setMergeId(e.target.value)}
          style={{ padding: 8, borderRadius: 8, border: '1px solid var(--nv-border)' }}
        />
        {error && <p className="nv-notice nv-notice-danger">{error}</p>}
        <div>
          <button type="submit" className="nv-btn nv-btn-primary">Bắt đầu nhập</button>
        </div>
      </form>

      {jobs.length > 0 && (
        <div style={{ marginTop: 18 }}>
          <h3>Tiến trình nhập</h3>
          {jobs.slice(0, 8).map((j) => (
            <div key={j.id} style={{ padding: 10, borderBottom: '1px solid var(--nv-border)' }}>
              <div><strong>{j.id}</strong> · {j.status}</div>
              {j.status === 'needs_input' && (
                <div className="nv-notice nv-notice-warn" style={{ marginTop: 6 }}>
                  {(j.result as { question?: string } | undefined)?.question}
                  <button type="button" className="nv-btn" style={{ marginLeft: 8 }} onClick={() => void resumeJob(j.id)}>
                    Tiếp tục tạo mới
                  </button>
                </div>
              )}
              {j.error && <div style={{ color: 'var(--nv-danger)' }}>{j.error.code}: {j.error.message}</div>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
