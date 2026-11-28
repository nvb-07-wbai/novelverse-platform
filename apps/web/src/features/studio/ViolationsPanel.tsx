import { useState } from 'react';
import type { StudioChapter, Violation } from '@novelverse/shared';
import { enqueue } from '../../data/jobs.js';
import {
  acceptPendingRewrite,
  approvePendingCanonPatch,
  cancelPendingRewrite,
  dismissViolation,
  rejectPendingCanonPatch,
} from '../../data/studio.js';
import { DiffView } from './DiffView.js';

interface ViolationsPanelProps {
  projectId: string;
  chapters: StudioChapter[];
  violations: Violation[];
  onRefresh: () => Promise<void>;
}

export function ViolationsPanel({
  projectId,
  chapters,
  violations,
  onRefresh,
}: ViolationsPanelProps) {
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);

  const openViolations = violations.filter((v) => v.status === 'open');
  const pendingRewrites = chapters.filter((c) => Boolean(c.pendingRewrite));

  async function requestRewrite(v: Violation) {
    const note = instructions[v.id]?.trim() || `Khắc phục vi phạm: ${v.suggestion}`;
    await enqueue('studio_rewrite', {
      projectId,
      chapterNo: v.chapterNo,
      instructions: note,
      violationIds: [v.id],
    });
    setMsg(`Đã xếp hàng viết lại chương ${v.chapterNo}.`);
  }

  async function acceptCanon(v: Violation) {
    await enqueue('studio_canon_update', { projectId, violationId: v.id });
    setMsg(`Đã gửi yêu cầu cập nhật Canon cho "${v.ruleTitle}".`);
  }

  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <h2>Vi phạm & Kiểm tra tính nhất quán ({openViolations.length} đang mở)</h2>
      {msg && <div style={{ color: 'var(--nv-muted)', fontSize: 13 }}>{msg}</div>}

      {pendingRewrites.map((ch) => (
        <div key={ch.no} className="nv-card" style={{ borderColor: 'var(--nv-ok)', display: 'grid', gap: 8 }}>
          <strong>Bản viết lại chờ duyệt — Chương {ch.no}: {ch.title}</strong>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--nv-muted)' }}>{ch.pendingRewrite?.rationale}</p>
          <DiffView oldText={ch.text} newText={ch.pendingRewrite?.text ?? ''} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="nv-btn nv-btn-primary"
              onClick={() => void acceptPendingRewrite(projectId, ch).then(onRefresh)}
            >
              Chấp nhận bản mới
            </button>
            <button
              type="button"
              className="nv-btn"
              onClick={() => void cancelPendingRewrite(projectId, ch.no).then(onRefresh)}
            >
              Giữ bản cũ
            </button>
          </div>
        </div>
      ))}

      {openViolations.map((v) => (
        <div key={v.id} className="nv-card" style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong>
              Chương {v.chapterNo} · {v.ruleTitle}
            </strong>
            <span style={{ color: v.severity === 'critical' ? 'var(--nv-danger)' : 'var(--nv-warn)' }}>
              {v.severity === 'critical' ? 'Nghiêm trọng' : 'Nhẹ'}
            </span>
          </div>
          {v.quote && (
            <blockquote style={{ margin: 0, paddingLeft: 10, borderLeft: '2px solid var(--nv-border)' }}>
              “{v.quote}”
            </blockquote>
          )}
          <p style={{ margin: 0 }}>{v.explanation}</p>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--nv-muted)' }}>Gợi ý: {v.suggestion}</p>

          {v.pendingCanonPatch && (
            <div style={{ padding: 10, borderRadius: 8, border: '1px solid var(--nv-ok)', display: 'grid', gap: 6 }}>
              <strong>
                Đề xuất cập nhật Canon ({v.pendingCanonPatch.isNew ? 'Thêm mục mới' : 'Cập nhật mục cũ'}): {v.pendingCanonPatch.title}
              </strong>
              <p style={{ margin: 0, fontSize: 13 }}>{v.pendingCanonPatch.body}</p>
              {v.pendingCanonPatch.synopsisPatch && (
                <p style={{ margin: 0, fontSize: 12, color: 'var(--nv-muted)' }}>
                  Cập nhật Synopsis: {v.pendingCanonPatch.synopsisPatch}
                </p>
              )}
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="nv-btn nv-btn-primary"
                  onClick={() => void approvePendingCanonPatch(projectId, v).then(onRefresh)}
                >
                  Duyệt cập nhật Canon
                </button>
                <button
                  type="button"
                  className="nv-btn"
                  onClick={() => void rejectPendingCanonPatch(projectId, v.id).then(onRefresh)}
                >
                  Hủy đề xuất
                </button>
              </div>
            </div>
          )}

          <input
            className="nv-input"
            placeholder="Hướng dẫn viết lại riêng (tùy chọn)"
            value={instructions[v.id] ?? ''}
            onChange={(e) => setInstructions((prev) => ({ ...prev, [v.id]: e.target.value }))}
          />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="nv-btn nv-btn-primary" onClick={() => void requestRewrite(v)}>
              AI viết lại
            </button>
            <button type="button" className="nv-btn" onClick={() => void acceptCanon(v)}>
              Đề xuất sửa Canon
            </button>
            <button
              type="button"
              className="nv-btn"
              onClick={() => void dismissViolation(projectId, v.id, v.chapterNo).then(onRefresh)}
            >
              Bỏ qua
            </button>
          </div>
        </div>
      ))}

      {openViolations.length === 0 && pendingRewrites.length === 0 && (
        <p style={{ color: 'var(--nv-muted)' }}>Không có vi phạm đang mở.</p>
      )}
    </div>
  );
}
