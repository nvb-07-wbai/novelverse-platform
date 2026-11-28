import { useEffect, useState, type FormEvent } from 'react';
import type { Skill, Story } from '@novelverse/shared';
import { listAllStories } from '../../data/stories.js';
import { createStudioProject, listSkills } from '../../data/studio.js';

export function NewProjectPage({
  onCreated,
  onCancel,
}: {
  onCreated: (id: string) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'original' | 'fanfic'>('original');
  const [sourceStoryId, setSourceStoryId] = useState('');
  const [genresText, setGenresText] = useState('Tiên Hiệp');
  const [targetChapters, setTargetChapters] = useState(30);
  const [selectedSkills, setSelectedSkills] = useState<string[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([listAllStories(), listSkills()]).then(([st, sk]) => {
      setStories(st);
      setSkills(sk);
    });
  }, []);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setError('Cần nhập tên project.');
      return;
    }
    if (mode === 'fanfic' && !sourceStoryId) {
      setError('Chọn truyện gốc trong thư viện cho chế độ Đồng nhân.');
      return;
    }
    const genres = genresText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const created = await createStudioProject({
      title,
      mode,
      genres,
      targetChapters,
      sourceStoryId: mode === 'fanfic' ? sourceStoryId : undefined,
      skillIds: selectedSkills,
    });
    onCreated(created.id);
  }

  return (
    <section className="nv-card">
      <h1>Tạo Project Studio mới</h1>
      <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: 10, marginTop: 12 }}>
        <input
          className="nv-input"
          placeholder="Tên truyện dự kiến"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
        />

        <div style={{ display: 'flex', gap: 12 }}>
          <label>
            <input type="radio" checked={mode === 'original'} onChange={() => setMode('original')} /> Sáng tác gốc
          </label>
          <label>
            <input type="radio" checked={mode === 'fanfic'} onChange={() => setMode('fanfic')} /> Đồng nhân (Fanfic)
          </label>
        </div>

        {mode === 'fanfic' && (
          <select
            className="nv-input"
            value={sourceStoryId}
            onChange={(e) => setSourceStoryId(e.target.value)}
          >
            <option value="">-- Chọn truyện gốc từ Thư viện --</option>
            {stories.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        )}

        <input
          className="nv-input"
          placeholder="Thể loại (phân cách bằng dấu phẩy)"
          value={genresText}
          onChange={(e) => setGenresText(e.target.value)}
        />

        <label>
          Số chương mục tiêu
          <input
            type="number"
            min={1}
            max={500}
            className="nv-input"
            value={targetChapters}
            onChange={(e) => setTargetChapters(Math.max(1, Number(e.target.value) || 1))}
          />
        </label>

        {skills.length > 0 && (
          <div>
            <strong>Skills áp dụng:</strong>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 6 }}>
              {skills.map((s) => {
                const checked = selectedSkills.includes(s.id);
                return (
                  <label key={s.id} style={{ fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedSkills((prev) =>
                          checked ? prev.filter((id) => id !== s.id) : [...prev, s.id],
                        )
                      }
                    />{' '}
                    {s.name} ({s.estTokens} tok)
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {error && <div style={{ color: 'var(--nv-danger)' }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="nv-btn nv-btn-primary">
            Khởi tạo Project
          </button>
          <button type="button" className="nv-btn" onClick={onCancel}>
            Hủy
          </button>
        </div>
      </form>
    </section>
  );
}
