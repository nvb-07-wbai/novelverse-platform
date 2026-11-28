import { useEffect, useState } from 'react';
import type { ShelfItem } from '@novelverse/shared';
import { listShelf } from '../../data/progress.js';

export function ShelfPage({ onOpenStory }: { onOpenStory: (storyId: string) => void }) {
  const [items, setItems] = useState<ShelfItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void listShelf()
      .then(setItems)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="nv-card">Đang tải tủ truyện…</div>;

  return (
    <section className="nv-card">
      <h1 style={{ marginTop: 0 }}>Tủ truyện của tôi</h1>
      {items.length === 0 ? (
        <p style={{ color: 'var(--nv-ink-muted)' }}>Bạn chưa lưu truyện nào vào tủ.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
          {items.map((item) => (
            <li key={item.storyId} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: 10, border: '1px solid var(--nv-border)', borderRadius: 8 }}>
              <span>
                <strong>{item.storyId}</strong> · {item.status} {item.favorite ? '★' : ''}
              </span>
              <button type="button" className="nv-btn" onClick={() => onOpenStory(item.storyId)}>
                Mở truyện
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
