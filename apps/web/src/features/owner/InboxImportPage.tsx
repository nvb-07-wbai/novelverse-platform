import { useEffect, useState, type FormEvent } from 'react';
import { jobId } from '@novelverse/shared';
import { enqueue, watchJobs, type JobView } from '../../data/jobs.js';

interface InboxFile {
  fileId: string;
  name: string;
  bytes: number;
}

export function InboxImportPage() {
  const [listJobs, setListJobs] = useState<JobView[]>([]);
  const [importJobs, setImportJobs] = useState<JobView[]>([]);
  const [selectedFile, setSelectedFile] = useState<InboxFile | null>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [chapterPattern, setChapterPattern] = useState('');

  useEffect(() => {
    const u1 = watchJobs({ type: 'list_inbox' }, setListJobs);
    const u2 = watchJobs({ type: 'upload_import' }, setImportJobs);
    return () => {
      u1();
      u2();
    };
  }, []);

  const latestList = listJobs.find((j) => j.status === 'done');
  const files = ((latestList?.result as { files?: InboxFile[] } | undefined)?.files ?? []);

  async function handleRefreshInbox() {
    const now = new Date();
    const stamp = now.toISOString().slice(0, 16).replace(/[-:T]/g, '');
    await enqueue('list_inbox', {}, { id: jobId('list_inbox', [stamp]), priority: 1 });
  }

  async function handleImport(e: FormEvent) {
    e.preventDefault();
    if (!selectedFile) return;
    const format = selectedFile.name.toLowerCase().endsWith('.epub') ? 'epub' : 'txt';
    await enqueue('upload_import', {
      inboxAssetId: selectedFile.fileId,
      format,
      ...(title.trim() ? { title: title.trim() } : {}),
      ...(author.trim() ? { author: author.trim() } : {}),
      ...(chapterPattern.trim() ? { chapterPattern: chapterPattern.trim() } : {}),
    });
    setSelectedFile(null);
    setTitle('');
    setAuthor('');
    setChapterPattern('');
  }

  return (
    <section className="nv-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <h1 style={{ margin: 0 }}>Nhập file từ hộp thư Drive</h1>
        <button type="button" className="nv-btn nv-btn-primary" onClick={() => void handleRefreshInbox()}>
          Quét private/inbox/
        </button>
      </div>
      <p style={{ color: 'var(--nv-ink-muted)' }}>
        Thả file <code>.txt</code> hoặc <code>.epub</code> vào thư mục <code>private/inbox/</code> trên Drive rồi bấm quét.
      </p>

      {files.length === 0 ? (
        <p className="nv-notice">Chưa có file nào được liệt kê.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
          {files.map((f) => (
            <li key={f.fileId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, border: '1px solid var(--nv-border)', borderRadius: 8 }}>
              <span>
                <strong>{f.name}</strong> ({Math.round(f.bytes / 1024)} KB)
              </span>
              <button
                type="button"
                className="nv-btn"
                onClick={() => {
                  setSelectedFile(f);
                  setTitle(f.name.replace(/\.(txt|epub)$/i, ''));
                }}
              >
                Chọn nhập
              </button>
            </li>
          ))}
        </ul>
      )}

      {selectedFile && (
        <form onSubmit={handleImport} style={{ display: 'grid', gap: 10, marginTop: 16 }}>
          <h3 style={{ margin: 0 }}>Nhập: {selectedFile.name}</h3>
          <input
            type="text"
            placeholder="Tên truyện"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            style={{ padding: 8, borderRadius: 8, border: '1px solid var(--nv-border)' }}
          />
          <input
            type="text"
            placeholder="Tác giả"
            value={author}
            onChange={(e) => setAuthor(e.target.value)}
            style={{ padding: 8, borderRadius: 8, border: '1px solid var(--nv-border)' }}
          />
          <input
            type="text"
            placeholder="Regex tiêu đề chương (tuỳ chọn)"
            value={chapterPattern}
            onChange={(e) => setChapterPattern(e.target.value)}
            style={{ padding: 8, borderRadius: 8, border: '1px solid var(--nv-border)' }}
          />
          <div>
            <button type="submit" className="nv-btn nv-btn-primary">
              Bắt đầu nhập truyện
            </button>
          </div>
        </form>
      )}

      {importJobs.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3>Lịch sử nhập file</h3>
          {importJobs.slice(0, 5).map((j) => (
            <div key={j.id} style={{ padding: '6px 0', borderBottom: '1px solid var(--nv-border)' }}>
              {j.id} — <strong>{j.status}</strong>
              {j.progress ? ` (${j.progress.done}/${j.progress.total})` : ''}
              {j.error ? ` — ${j.error.code}: ${j.error.message}` : ''}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
