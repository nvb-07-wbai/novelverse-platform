import { useEffect, useState } from 'react';
import type { Ledger, StudioChapter } from '@novelverse/shared';
import { SafeMarkdown } from '../../components/SafeMarkdown.js';
import { enqueue } from '../../data/jobs.js';
import { saveManualStudioChapter } from '../../data/studio.js';

interface ChapterEditorProps {
  projectId: string;
  chapters: StudioChapter[];
  ledger: Ledger | null;
  onRefresh: () => Promise<void>;
}

export function ChapterEditor({ projectId, chapters, ledger, onRefresh }: ChapterEditorProps) {
  const [selectedNo, setSelectedNo] = useState<number>(chapters[0]?.no ?? 1);
  const current = chapters.find((c) => c.no === selectedNo) ?? chapters[0];
  const [text, setText] = useState(current?.text ?? '');
  const [preview, setPreview] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setText(current?.text ?? '');
  }, [current?.no, current?.text]);

  async function saveEdit() {
    if (!current) return;
    await saveManualStudioChapter(projectId, current.no, text, current.version);
    setMsg(`Đã lưu chương ${current.no}. Các chương sau đã được đánh dấu cần kiểm tra lại.`);
    await onRefresh();
  }

  async function runRecheck() {
    const staleChapters = chapters.filter((c) => c.needsRecheck);
    if (staleChapters.length === 0) return;
    const from = Math.min(...staleChapters.map((c) => c.no));
    const to = Math.max(...staleChapters.map((c) => c.no));
    await enqueue('studio_recheck', { projectId, from, to });
    setMsg(`Đã xếp hàng kiểm tra lại từ chương ${from} đến ${to}.`);
  }

  const recheckCount = chapters.filter((c) => c.needsRecheck).length;

  return (
    <div className="nv-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h2>Trình soạn thảo Chương ({chapters.length})</h2>
        {(recheckCount > 0 || ledger?.stale) && (
          <button type="button" className="nv-btn nv-btn-primary" onClick={() => void runRecheck()}>
            Kiểm tra lại ({recheckCount} chương cần recheck)
          </button>
        )}
      </div>

      {chapters.length === 0 ? (
        <p style={{ color: 'var(--nv-muted)' }}>Chưa có chương nào. Hãy duyệt Arc và chạy AI viết Arc.</p>
      ) : (
        <>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="nv-input"
              value={current?.no ?? 1}
              onChange={(e) => setSelectedNo(Number(e.target.value))}
            >
              {chapters.map((c) => (
                <option key={c.no} value={c.no}>
                  Ch.{c.no}: {c.title} ({c.status}
                  {c.needsRecheck ? ' · Cần recheck' : ''})
                </option>
              ))}
            </select>
            <button type="button" className="nv-btn" onClick={() => setPreview((p) => !p)}>
              {preview ? 'Chỉnh sửa' : 'Xem trước Markdown'}
            </button>
          </div>

          {preview ? (
            <div style={{ border: '1px solid var(--nv-border)', padding: 12, borderRadius: 8 }}>
              <SafeMarkdown content={text} />
            </div>
          ) : (
            <textarea
              className="nv-input"
              rows={14}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          )}

          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <button type="button" className="nv-btn nv-btn-primary" onClick={() => void saveEdit()}>
              Lưu chỉnh sửa thủ công
            </button>
            {msg && <span style={{ fontSize: 13, color: 'var(--nv-muted)' }}>{msg}</span>}
          </div>
        </>
      )}
    </div>
  );
}
