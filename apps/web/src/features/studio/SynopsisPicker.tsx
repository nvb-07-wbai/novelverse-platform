import { useState } from 'react';
import type { StudioProject } from '@novelverse/shared';
import { SafeMarkdown } from '../../components/SafeMarkdown.js';
import { enqueue } from '../../data/jobs.js';
import { updateStudioProject } from '../../data/studio.js';

export function SynopsisPicker({
  project,
  onRefresh,
}: {
  project: StudioProject;
  onRefresh: () => Promise<void>;
}) {
  const [synopsis, setSynopsis] = useState(project.synopsis ?? '');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function requestOptions() {
    await enqueue('studio_synopsis', { projectId: project.id });
    setStatusMsg('Đã gửi yêu cầu tạo 3 phương án cốt truyện. Worker sẽ cập nhật khi xong.');
  }

  async function saveFinal() {
    await updateStudioProject(project.id, { synopsis });
    setStatusMsg('Đã lưu cốt truyện chính thức.');
    await onRefresh();
  }

  return (
    <div className="nv-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>Cốt truyện tổng (Synopsis)</h2>
        <button type="button" className="nv-btn nv-btn-primary" onClick={() => void requestOptions()}>
          AI gợi ý 3 hướng
        </button>
      </div>

      {project.synopsisOptions && project.synopsisOptions.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <strong>Chọn một gợi ý để chép vào bản chỉnh sửa:</strong>
          {project.synopsisOptions.map((opt, idx) => (
            <div key={idx} style={{ border: '1px solid var(--nv-border)', borderRadius: 8, padding: 10 }}>
              <SafeMarkdown content={opt} />
              <button
                type="button"
                className="nv-btn"
                style={{ marginTop: 6 }}
                onClick={() => setSynopsis(opt)}
              >
                Chọn phương án {idx + 1}
              </button>
            </div>
          ))}
        </div>
      )}

      <textarea
        className="nv-input"
        rows={6}
        placeholder="Chỉnh sửa cốt truyện tổng của bạn..."
        value={synopsis}
        onChange={(e) => setSynopsis(e.target.value)}
      />
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <button type="button" className="nv-btn nv-btn-primary" onClick={() => void saveFinal()}>
          Lưu Synopsis
        </button>
        {statusMsg && <span style={{ color: 'var(--nv-muted)', fontSize: 13 }}>{statusMsg}</span>}
      </div>
    </div>
  );
}
