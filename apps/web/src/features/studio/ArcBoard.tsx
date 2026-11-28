import { useState } from 'react';
import { jobId, type Arc } from '@novelverse/shared';
import { enqueue, enqueueOrResume } from '../../data/jobs.js';
import { saveArc } from '../../data/studio.js';

export function ArcBoard({
  projectId,
  arcs,
  onRefresh,
}: {
  projectId: string;
  arcs: Arc[];
  onRefresh: () => Promise<void>;
}) {
  const [msg, setMsg] = useState<string | null>(null);

  async function generateStoryOutline() {
    await enqueue('studio_outline', { projectId, scope: 'story' });
    setMsg('Đã tạo job lập dàn ý các Arc.');
  }

  async function approveArc(arc: Arc) {
    await saveArc(projectId, { ...arc, status: 'approved' });
    await onRefresh();
  }

  async function outlineArc(arcId: string) {
    await enqueue('studio_outline', { projectId, scope: 'arc', arcId });
    setMsg(`Đã tạo job lập dàn ý chương cho ${arcId}.`);
  }

  async function writeArc(arc: Arc) {
    const id = jobId('studio_write_arc', [projectId, arc.id]);
    const outcome = await enqueueOrResume('studio_write_arc', { projectId, arcId: arc.id }, { id, isOwner: true });
    if (outcome === 'resumed') {
      setMsg(`Đã tiếp tục job viết ${arc.id}.`);
    } else if (outcome === 'already_active') {
      setMsg(`Job viết ${arc.id} đang chờ hoặc đang chạy.`);
    } else {
      setMsg(`Đã xếp hàng viết ${arc.id}.`);
    }
  }

  return (
    <div className="nv-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Bảng Arc ({arcs.length})</h2>
        <button type="button" className="nv-btn nv-btn-primary" onClick={() => void generateStoryOutline()}>
          AI lập dàn ý Arc
        </button>
      </div>
      {msg && <div style={{ fontSize: 13, color: 'var(--nv-muted)' }}>{msg}</div>}

      {arcs.map((arc) => (
        <div key={arc.id} style={{ border: '1px solid var(--nv-border)', borderRadius: 8, padding: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div>
              <strong>
                Arc {arc.no}: {arc.title}
              </strong>{' '}
              <small style={{ color: 'var(--nv-muted)' }}>
                (Chương {arc.startChapter}–{arc.endChapter} · {arc.status})
              </small>
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button type="button" className="nv-btn" onClick={() => void outlineArc(arc.id)}>
                Dàn ý từng chương
              </button>
              {arc.status === 'planned' && (
                <button type="button" className="nv-btn nv-btn-primary" onClick={() => void approveArc(arc)}>
                  Duyệt Arc
                </button>
              )}
              {(arc.status === 'approved' || arc.status === 'needs_review') && (
                <button type="button" className="nv-btn nv-btn-primary" onClick={() => void writeArc(arc)}>
                  {arc.status === 'needs_review' ? 'Tiếp tục viết Arc' : 'Viết Arc'}
                </button>
              )}
            </div>
          </div>
          <p style={{ margin: '6px 0 2px' }}>
            <strong>Mục tiêu:</strong> {arc.goal}
          </p>
          <p style={{ margin: '2px 0' }}>
            <strong>Kết thúc Arc:</strong> {arc.ending}
          </p>
          {arc.chapterOutlines.length > 0 && (
            <details style={{ marginTop: 8 }}>
              <summary>Xem dàn ý {arc.chapterOutlines.length} chương</summary>
              <ul style={{ marginTop: 6, paddingLeft: 20 }}>
                {arc.chapterOutlines.map((c) => (
                  <li key={c.no}>
                    <strong>Ch.{c.no}:</strong> {c.outline}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ))}
    </div>
  );
}
