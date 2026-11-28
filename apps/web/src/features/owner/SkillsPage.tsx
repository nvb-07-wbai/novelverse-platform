import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { estimateSkillTokens, MAX_SKILL_BYTES, type Skill } from '@novelverse/shared';
import { deleteSkill, listSkills, saveSkill } from '../../data/studio.js';

export function SkillsPage() {
  const [skills, setSkills] = useState<Skill[]>([]);
  const [editingId, setEditingId] = useState<string | undefined>();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [content, setContent] = useState('');
  const [fileName, setFileName] = useState('skill.md');
  const [error, setError] = useState<string | null>(null);

  async function refresh() {
    setSkills(await listSkills());
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/\.(md|txt)$/i.test(file.name)) {
      setError('Chỉ hỗ trợ file .md hoặc .txt.');
      return;
    }
    if (file.size > MAX_SKILL_BYTES) {
      setError('File skill vượt quá giới hạn 50 KB.');
      return;
    }
    const text = await file.text();
    setFileName(file.name);
    if (!name.trim()) setName(file.name.replace(/\.(md|txt)$/i, ''));
    setContent(text);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !content.trim()) {
      setError('Cần nhập tên và nội dung skill.');
      return;
    }
    if (new Blob([content]).size > MAX_SKILL_BYTES) {
      setError('Nội dung skill vượt quá 50 KB.');
      return;
    }
    await saveSkill({ id: editingId, name, description, content, fileName });
    setEditingId(undefined);
    setName('');
    setDescription('');
    setContent('');
    setFileName('skill.md');
    await refresh();
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <section className="nv-card">
        <h1>Thư viện Skill viết truyện</h1>
        <p style={{ color: 'var(--nv-muted)', marginTop: 4 }}>
          Upload file <code>.md</code> / <code>.txt</code> (tối đa 50 KB) để gắn vào Project Studio.
        </p>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: 'grid', gap: 10, marginTop: 12 }}>
          <label>
            Tải file (.md, .txt ≤ 50 KB)
            <input type="file" accept=".md,.txt,text/markdown,text/plain" onChange={(e) => void handleFileChange(e)} />
          </label>
          <input
            className="nv-input"
            placeholder="Tên skill (vd: Nhịp tiên hiệp chậm rãi)"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <input
            className="nv-input"
            placeholder="Mô tả ngắn"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <textarea
            className="nv-input"
            rows={6}
            placeholder="Nội dung hướng dẫn phong cách / kỹ thuật..."
            value={content}
            onChange={(e) => setContent(e.target.value)}
            required
          />
          <div style={{ fontSize: 13, color: 'var(--nv-muted)' }}>
            Ước lượng: ~{estimateSkillTokens(content)} tokens
          </div>
          {error && <div style={{ color: 'var(--nv-danger)' }}>{error}</div>}
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="nv-btn nv-btn-primary">
              {editingId ? 'Cập nhật Skill' : 'Lưu Skill'}
            </button>
            {editingId && (
              <button
                type="button"
                className="nv-btn"
                onClick={() => {
                  setEditingId(undefined);
                  setName('');
                  setDescription('');
                  setContent('');
                }}
              >
                Hủy sửa
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="nv-card">
        <h2>Danh sách Skill ({skills.length})</h2>
        <div style={{ display: 'grid', gap: 10, marginTop: 10 }}>
          {skills.map((s) => (
            <div key={s.id} style={{ border: '1px solid var(--nv-border)', padding: 10, borderRadius: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <strong>
                  {s.name} <small style={{ color: 'var(--nv-muted)' }}>({s.estTokens} tok · {s.fileName})</small>
                </strong>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="nv-btn"
                    onClick={() => {
                      setEditingId(s.id);
                      setName(s.name);
                      setDescription(s.description);
                      setContent(s.content);
                      setFileName(s.fileName);
                    }}
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    className="nv-btn"
                    onClick={() => void deleteSkill(s.id).then(refresh)}
                  >
                    Xóa
                  </button>
                </div>
              </div>
              {s.description && <p style={{ margin: '4px 0', color: 'var(--nv-muted)' }}>{s.description}</p>}
            </div>
          ))}
          {skills.length === 0 && <p style={{ color: 'var(--nv-muted)' }}>Chưa có skill nào.</p>}
        </div>
      </section>
    </div>
  );
}
