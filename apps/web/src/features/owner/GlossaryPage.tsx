import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { slugify, type GlossaryTerm, type GlossaryTermType } from '@novelverse/shared';
import { deleteGlossaryTerm, listGlossary, saveGlossaryTerm } from '../../data/stories.js';

export function GlossaryPage({ storyId }: { storyId: string }) {
  const [terms, setTerms] = useState<GlossaryTerm[]>([]);
  const [source, setSource] = useState('');
  const [target, setTarget] = useState('');
  const [type, setType] = useState<GlossaryTermType>('person');

  const refresh = useCallback(async () => {
    setTerms(await listGlossary(storyId));
  }, [storyId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!source.trim() || !target.trim()) return;
    await saveGlossaryTerm(storyId, {
      id: slugify(source) || `term-${Date.now()}`,
      source: source.trim(),
      target: target.trim(),
      type,
      status: 'approved',
      firstChapter: 1,
    });
    setSource('');
    setTarget('');
    await refresh();
  }

  return (
    <section className="nv-card">
      <h1 style={{ marginTop: 0 }}>Bảng thuật ngữ ({storyId})</h1>
      <form onSubmit={handleAdd} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 16 }}>
        <input placeholder="Từ gốc" value={source} onChange={(e) => setSource(e.target.value)} required />
        <input placeholder="Dịch sang" value={target} onChange={(e) => setTarget(e.target.value)} required />
        <select value={type} onChange={(e) => setType(e.target.value as GlossaryTermType)}>
          <option value="person">Nhân vật</option>
          <option value="place">Địa danh</option>
          <option value="skill">Công pháp</option>
          <option value="realm">Cảnh giới</option>
          <option value="item">Vật phẩm</option>
          <option value="other">Khác</option>
        </select>
        <button type="submit" className="nv-btn nv-btn-primary">Thêm &amp; Duyệt</button>
      </form>
      <div style={{ display: 'grid', gap: 8 }}>
        {terms.map((t) => (
          <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 8, border: '1px solid var(--nv-border)', borderRadius: 8 }}>
            <span>
              <strong>{t.source}</strong> → {t.target} ({t.type} · {t.status})
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              {t.status === 'suggested' && (
                <button
                  type="button"
                  className="nv-btn nv-btn-primary"
                  onClick={() => void saveGlossaryTerm(storyId, { ...t, status: 'approved' }).then(refresh)}
                >
                  Duyệt
                </button>
              )}
              <button
                type="button"
                className="nv-btn nv-btn-danger"
                onClick={() => void deleteGlossaryTerm(storyId, t.id).then(refresh)}
              >
                Xóa
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
