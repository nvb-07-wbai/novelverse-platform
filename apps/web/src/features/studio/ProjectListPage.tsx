import { useEffect, useState } from 'react';
import type { StudioProject } from '@novelverse/shared';
import { listStudioProjects } from '../../data/studio.js';

interface ProjectListPageProps {
  onOpenProject: (id: string) => void;
  onNewProject: () => void;
  onOpenSkills: () => void;
}

export function ProjectListPage({ onOpenProject, onNewProject, onOpenSkills }: ProjectListPageProps) {
  const [projects, setProjects] = useState<StudioProject[]>([]);

  useEffect(() => {
    void listStudioProjects().then(setProjects);
  }, []);

  return (
    <section className="nv-card">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <h1>AI Writing Studio</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="nv-btn" onClick={onOpenSkills}>
            Quản lý Skills
          </button>
          <button type="button" className="nv-btn nv-btn-primary" onClick={onNewProject}>
            + Tạo Project mới
          </button>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 10, marginTop: 14 }}>
        {projects.map((p) => (
          <div
            key={p.id}
            style={{
              border: '1px solid var(--nv-border)',
              borderRadius: 8,
              padding: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <div>
              <strong>{p.title}</strong>
              <div style={{ fontSize: 13, color: 'var(--nv-muted)' }}>
                {p.mode === 'fanfic' ? 'Đồng nhân' : 'Sáng tác gốc'} · {p.genres.join(', ') || 'Chưa gắn thể loại'} ·{' '}
                {p.targetChapters} chương · Trạng thái: {p.status}
              </div>
            </div>
            <button type="button" className="nv-btn" onClick={() => onOpenProject(p.id)}>
              Mở Studio
            </button>
          </div>
        ))}
        {projects.length === 0 && <p style={{ color: 'var(--nv-muted)' }}>Chưa có dự án Studio nào.</p>}
      </div>
    </section>
  );
}
