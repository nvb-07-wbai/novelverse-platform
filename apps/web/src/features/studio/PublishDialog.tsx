import { useState } from 'react';
import type { StudioProject } from '@novelverse/shared';
import { enqueue } from '../../data/jobs.js';

export function PublishDialog({ project }: { project: StudioProject }) {
  const [visibility, setVisibility] = useState<'private' | 'shared'>('private');
  const [confirmDerived, setConfirmDerived] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const needsDerivedConfirm = project.mode === 'fanfic' && visibility === 'shared';

  async function handlePublish() {
    setErr(null);
    if (needsDerivedConfirm && !confirmDerived) {
      setErr('Truyện đồng nhân (derived) cần xác nhận trước khi chia sẻ tới Reader.');
      return;
    }
    await enqueue('studio_publish', {
      projectId: project.id,
      visibility,
      ...(needsDerivedConfirm ? { confirmDerived: true } : {}),
    });
    setMsg('Đã tạo job xuất bản vào Thư viện.');
  }

  return (
    <div className="nv-card" style={{ display: 'grid', gap: 10 }}>
      <h2>Xuất bản sang Thư viện</h2>
      <p style={{ margin: 0, fontSize: 13, color: 'var(--nv-muted)' }}>
        Mỗi lần xuất bản tạo snapshot sang Thư viện (Reader chỉ thấy bản đã xuất bản; các chỉnh sửa sau này trong Studio không tự thay đổi bản đọc cho tới khi bạn bấm Xuất bản lại).
        {project.publishedStoryId && ` · Story ID: ${project.publishedStoryId}`}
      </p>

      <div style={{ display: 'flex', gap: 14 }}>
        <label>
          <input
            type="radio"
            checked={visibility === 'private'}
            onChange={() => setVisibility('private')}
          />{' '}
          Riêng tư (chỉ Owner)
        </label>
        <label>
          <input
            type="radio"
            checked={visibility === 'shared'}
            onChange={() => setVisibility('shared')}
          />{' '}
          Chia sẻ với Reader
        </label>
      </div>

      {needsDerivedConfirm && (
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--nv-warn)' }}>
          <input
            type="checkbox"
            checked={confirmDerived}
            onChange={(e) => setConfirmDerived(e.target.checked)}
          />
          Xác nhận truyện đồng nhân (derived) được phép chia sẻ cho Reader
        </label>
      )}

      {err && <div style={{ color: 'var(--nv-danger)' }}>{err}</div>}
      {msg && <div style={{ color: 'var(--nv-ok)' }}>{msg}</div>}

      <div>
        <button type="button" className="nv-btn nv-btn-primary" onClick={() => void handlePublish()}>
          {project.publishedStoryId ? 'Cập nhật bản xuất bản' : 'Xuất bản ngay'}
        </button>
      </div>
    </div>
  );
}
