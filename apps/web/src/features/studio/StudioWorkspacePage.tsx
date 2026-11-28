import { useCallback, useEffect, useState } from 'react';
import type {
  Arc,
  BibleEntry,
  Ledger,
  ResearchReport,
  StudioChapter,
  StudioProject,
  Violation,
} from '@novelverse/shared';
import { enqueue } from '../../data/jobs.js';
import { getSettingsAi } from '../../data/settings.js';
import {
  getCurrentLedger,
  getStudioProject,
  listArcs,
  listBibleEntries,
  listResearchReports,
  listStudioChapters,
  listViolations,
  updateStudioProject,
} from '../../data/studio.js';
import { ArcBoard } from './ArcBoard.js';
import { BibleEditor } from './BibleEditor.js';
import { ChapterEditor } from './ChapterEditor.js';
import { ImagePromptsTab } from './ImagePromptsTab.js';
import { PublishDialog } from './PublishDialog.js';
import { SynopsisPicker } from './SynopsisPicker.js';
import { ViolationsPanel } from './ViolationsPanel.js';
import { VisualStylePanel } from './VisualStylePanel.js';

type TabKey = 'research' | 'bible' | 'outline' | 'write' | 'extra';

export function StudioWorkspacePage({
  projectId,
  onBack,
  extraTab,
}: {
  projectId: string;
  onBack: () => void;
  extraTab?: (props: {
    project: StudioProject;
    chapters: StudioChapter[];
    onRefresh: () => Promise<void>;
  }) => React.ReactNode;
}) {
  const [project, setProject] = useState<StudioProject | null>(null);
  const [research, setResearch] = useState<ResearchReport[]>([]);
  const [bible, setBible] = useState<BibleEntry[]>([]);
  const [arcs, setArcs] = useState<Arc[]>([]);
  const [chapters, setChapters] = useState<StudioChapter[]>([]);
  const [violations, setViolations] = useState<Violation[]>([]);
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [freeTierWarning, setFreeTierWarning] = useState(true);
  const [tab, setTab] = useState<TabKey>('research');
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const [p, r, b, a, c, v, l, ai] = await Promise.all([
      getStudioProject(projectId),
      listResearchReports(projectId),
      listBibleEntries(projectId),
      listArcs(projectId),
      listStudioChapters(projectId),
      listViolations(projectId),
      getCurrentLedger(projectId),
      getSettingsAi(),
    ]);
    setProject(p);
    setResearch(r);
    setBible(b);
    setArcs(a);
    setChapters(c);
    setViolations(v);
    setLedger(l);
    setFreeTierWarning(ai.freeTierWarning);
  }, [projectId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!project) return <div className="nv-card">Đang tải Studio Project…</div>;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <section className="nv-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div>
            <button type="button" className="nv-btn" onClick={onBack}>
              ← Danh sách Project
            </button>
            <h1 style={{ marginTop: 8 }}>{project.title}</h1>
            <small style={{ color: 'var(--nv-muted)' }}>
              {project.mode} · {project.targetChapters} chương · trạng thái: {project.status}
            </small>
          </div>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 14 }}>
            <input
              type="checkbox"
              checked={project.imagePromptsEnabled}
              onChange={(e) =>
                void updateStudioProject(project.id, { imagePromptsEnabled: e.target.checked }).then(refresh)
              }
            />
            Bật gợi ý prompt ảnh
          </label>
        </div>

        {freeTierWarning && (
          <div
            role="note"
            style={{
              marginTop: 10,
              padding: 10,
              borderRadius: 8,
              border: '1px solid var(--nv-warn)',
              fontSize: 13,
            }}
          >
            Lưu ý quyền riêng tư (Gemini free tier): nội dung gửi lên có thể được Google sử dụng để cải thiện sản phẩm và người đánh giá có thể đọc (SEC-60). Có thể tắt cảnh báo trong Cài đặt nếu đã dùng gói trả phí.
          </div>
        )}

        <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          {(
            [
              ['research', '1. Nghiên cứu'],
              ['bible', `2. World Bible (${bible.length})`],
              ['outline', `3. Cốt truyện & Arc (${arcs.length})`],
              ['write', `4. Viết & Kiểm tra (${chapters.length})`],
              ['extra', '5. Ảnh & Xuất bản'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              className={`nv-btn ${tab === k ? 'nv-btn-primary' : ''}`}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {tab === 'research' && (
        <section className="nv-card" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h2>Nghiên cứu thể loại</h2>
            <button
              type="button"
              className="nv-btn nv-btn-primary"
              onClick={() =>
                void enqueue('studio_research', { projectId: project.id, useWeb: false }).then(() =>
                  setMsg('Đã xếp hàng nghiên cứu thể loại.'),
                )
              }
            >
              Chạy Nghiên cứu
            </button>
          </div>
          {msg && <div style={{ fontSize: 13, color: 'var(--nv-muted)' }}>{msg}</div>}
          {research.map((rep) => (
            <div key={rep.id} style={{ border: '1px solid var(--nv-border)', padding: 10, borderRadius: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>Báo cáo {rep.id}</strong>
                <button
                  type="button"
                  className="nv-btn"
                  onClick={() =>
                    void enqueue('studio_draft_bible', {
                      projectId: project.id,
                      researchId: rep.id,
                    }).then(() => setMsg('Đã tạo job phác thảo World Bible.'))
                  }
                >
                  Tạo World Bible từ báo cáo này
                </button>
              </div>
              <p style={{ margin: '6px 0' }}>Nhịp truyện: {rep.report.pacing_notes}</p>
              <p style={{ margin: '4px 0', fontSize: 13 }}>Mô-típ phổ biến: {rep.report.common_tropes.join(', ')}</p>
              <p style={{ margin: '4px 0', fontSize: 13 }}>Rủi ro: {rep.report.risks.join(', ')}</p>
            </div>
          ))}
        </section>
      )}

      {tab === 'bible' && (
        <BibleEditor
          projectId={project.id}
          entries={bible}
          hasChapters={chapters.length > 0}
          onRefresh={refresh}
        />
      )}

      {tab === 'outline' && (
        <div style={{ display: 'grid', gap: 14 }}>
          <SynopsisPicker project={project} onRefresh={refresh} />
          <ArcBoard projectId={project.id} arcs={arcs} onRefresh={refresh} />
        </div>
      )}

      {tab === 'write' && (
        <div style={{ display: 'grid', gap: 14 }}>
          <ViolationsPanel
            projectId={project.id}
            chapters={chapters}
            violations={violations}
            onRefresh={refresh}
          />
          <ChapterEditor
            projectId={project.id}
            chapters={chapters}
            ledger={ledger}
            onRefresh={refresh}
          />
        </div>
      )}

      {tab === 'extra' && (
        extraTab ? (
          extraTab({ project, chapters, onRefresh: refresh })
        ) : (
          <div style={{ display: 'grid', gap: 14 }}>
            <PublishDialog project={project} />
            <VisualStylePanel project={project} />
            <ImagePromptsTab project={project} chapters={chapters} />
          </div>
        )
      )}
    </div>
  );
}
