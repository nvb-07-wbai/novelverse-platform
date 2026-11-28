import { useEffect, useState } from 'react';
import type { Story } from '@novelverse/shared';
import { enqueue } from '../../data/jobs.js';
import { getSettingsAi } from '../../data/settings.js';
import { listAllStories, updateStoryMeta } from '../../data/stories.js';
import { getTodayAiUsage } from '../../data/usage.js';

export function StoryAdminPage({ onOpenGlossary }: { onOpenGlossary: (storyId: string) => void }) {
  const [stories, setStories] = useState<Story[]>([]);
  const [remainingTokens, setRemainingTokens] = useState<number>(250_000);
  const [engine, setEngine] = useState<'gemini' | 'ollama'>('gemini');
  const [msg, setMsg] = useState<string | null>(null);

  async function refresh() {
    const [list, ai, usage] = await Promise.all([listAllStories(), getSettingsAi(), getTodayAiUsage()]);
    setStories(list);
    setRemainingTokens(Math.max(0, ai.dailyTokenBudget - (usage?.totalTokens ?? 0)));
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function toggleVisibility(story: Story) {
    const next = story.visibility === 'shared' ? 'private' : 'shared';
    if (story.origin === 'derived' && next === 'shared') {
      const confirmed = window.confirm('Truyện phái sinh (derived). Xác nhận chia sẻ tới Reader?');
      if (!confirmed) return;
      await enqueue('set_visibility', { storyId: story.id, visibility: next, confirmDerived: true });
    } else {
      await enqueue('set_visibility', { storyId: story.id, visibility: next });
    }
    setMsg(`Đã xếp hàng đổi chế độ ${story.title} -> ${next}`);
  }

  return (
    <section className="nv-card" style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <h1 style={{ margin: 0 }}>Quản trị truyện</h1>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 13 }}>Ngân sách còn: {remainingTokens.toLocaleString('vi-VN')} token</span>
          <select value={engine} onChange={(e) => setEngine(e.target.value as 'gemini' | 'ollama')}>
            <option value="gemini">Dịch bằng Gemini</option>
            <option value="ollama">Dịch bằng Ollama</option>
          </select>
        </div>
      </div>

      {msg && <p className="nv-notice">{msg}</p>}

      {stories.map((s) => (
        <div key={s.id} style={{ padding: 12, border: '1px solid var(--nv-border)', borderRadius: 8, display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <strong>{s.title}</strong>
            <span>{s.visibility} · {s.origin} · {s.chapterCount} ch</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button type="button" className="nv-btn" onClick={() => void toggleVisibility(s)}>
              Đổi sang {s.visibility === 'shared' ? 'private' : 'shared'}
            </button>
            <button
              type="button"
              className="nv-btn"
              onClick={() => void enqueue('suggest_tags', { storyId: s.id }, { id: `suggest_tags:${s.id}` })}
            >
              Gợi ý tag
            </button>
            {s.sourceLanguage === 'zh' && (
              <>
                <button
                  type="button"
                  className="nv-btn"
                  onClick={() => void enqueue('translate', { storyId: s.id, from: 1, to: Math.max(1, s.chapterCount), engine, retranslate: false })}
                >
                  Dịch chương mới ({engine})
                </button>
                <button type="button" className="nv-btn" onClick={() => onOpenGlossary(s.id)}>
                  Thuật ngữ
                </button>
              </>
            )}
            <button
              type="button"
              className="nv-btn"
              onClick={() => void updateStoryMeta(s.id, { status: s.status === 'completed' ? 'ongoing' : 'completed' }).then(refresh)}
            >
              Đổi trạng thái ({s.status})
            </button>
            <button
              type="button"
              className="nv-btn nv-btn-danger"
              onClick={() => {
                if (window.confirm(`Gỡ truyện "${s.title}"?`)) {
                  void enqueue('delete_story', { storyId: s.id }, { id: `delete_story:${s.id}` });
                }
              }}
            >
              Gỡ truyện
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
