import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CatalogItem, StoryVisibility, Tag } from '@novelverse/shared';
import { getCatalog, listTags } from '../../data/catalog.js';
import { filterAndSearchCatalog } from './useSearch.js';

interface LibraryViewProps {
  items: CatalogItem[];
  tags: Tag[];
  isOwner: boolean;
  scope: StoryVisibility;
  onScopeChange: (scope: StoryVisibility) => void;
  onOpenStory: (storyId: string) => void;
  onRefresh?: () => void;
}

const STATUS_LABEL: Record<string, string> = {
  ongoing: 'Đang ra',
  completed: 'Hoàn thành',
  dropped: 'Tạm ngưng',
};

export function LibraryView({
  items,
  tags,
  isOwner,
  scope,
  onScopeChange,
  onOpenStory,
  onRefresh,
}: LibraryViewProps) {
  const [query, setQuery] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMode, setTagMode] = useState<'AND' | 'OR'>('AND');
  const [sortBy, setSortBy] = useState<'updatedAt' | 'title'>('updatedAt');

  const filtered = useMemo(
    () => filterAndSearchCatalog(items, { query, selectedTags, tagMode, sortBy }),
    [items, query, selectedTags, tagMode, sortBy],
  );

  const tagMap = useMemo(() => new Map(tags.map((t) => [t.id, t.name])), [tags]);

  function toggleTag(id: string) {
    setSelectedTags((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  }

  return (
    <section>
      <div className="nv-card" style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h1 style={{ margin: 0 }}>Mục lục truyện</h1>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {isOwner && (
              <select
                aria-label="Phạm vi thư viện"
                value={scope}
                onChange={(e) => onScopeChange(e.target.value as StoryVisibility)}
                style={{ padding: '6px 10px', borderRadius: 8, border: '1px solid var(--nv-border)' }}
              >
                <option value="shared">Chia sẻ (shared)</option>
                <option value="private">Riêng tư (private)</option>
              </select>
            )}
            {onRefresh && (
              <button type="button" className="nv-btn" onClick={onRefresh}>
                Làm mới
              </button>
            )}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="search"
            placeholder="Tìm theo tên truyện hoặc tác giả..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ flex: '1 1 240px', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--nv-border)' }}
          />
          <select
            aria-label="Sắp xếp"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'updatedAt' | 'title')}
            style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--nv-border)' }}
          >
            <option value="updatedAt">Mới cập nhật</option>
            <option value="title">Theo tên A–Z</option>
          </select>
          <button
            type="button"
            className="nv-btn"
            onClick={() => setTagMode((m) => (m === 'AND' ? 'OR' : 'AND'))}
          >
            Lọc tag: {tagMode}
          </button>
        </div>

        {tags.length > 0 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {tags.map((t) => {
              const active = selectedTags.includes(t.id);
              return (
                <button
                  key={t.id}
                  type="button"
                  className={`nv-btn ${active ? 'nv-btn-primary' : ''}`}
                  style={{ padding: '4px 10px', fontSize: 13 }}
                  onClick={() => toggleTag(t.id)}
                >
                  {t.name}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {filtered.length === 0 ? (
        <div className="nv-card">Chưa có truyện phù hợp bộ lọc.</div>
      ) : (
        <div className="nv-grid" role="list" aria-label="Mục lục truyện">
          {filtered.map((story) => (
            <a
              key={story.id}
              href={`/story/${story.id}`}
              role="listitem"
              className="nv-story-tile"
              onClick={(e) => {
                e.preventDefault();
                onOpenStory(story.id);
              }}
            >
              <div className="nv-cover" aria-hidden="true">
                <span style={{ fontSize: 28, fontWeight: 700, letterSpacing: '0.04em' }}>
                  {story.title.slice(0, 2).toUpperCase()}
                </span>
              </div>
              <div>
                <div style={{ fontWeight: 600, marginBottom: 2 }}>{story.title}</div>
                <div style={{ fontSize: 13, color: 'var(--nv-ink-muted)' }}>{story.author}</div>
              </div>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {story.tagIds.slice(0, 3).map((tid) => (
                  <span key={tid} className="nv-tag">
                    {tagMap.get(tid) ?? tid}
                  </span>
                ))}
              </div>
              <div style={{ marginTop: 'auto', fontSize: 12, color: 'var(--nv-ink-muted)', display: 'flex', justifyContent: 'space-between' }}>
                <span>{STATUS_LABEL[story.status] ?? story.status}</span>
                <span>
                  {story.chapterCount} ch · {story.audioReadyCount} audio
                </span>
              </div>
            </a>
          ))}
        </div>
      )}
    </section>
  );
}

export function LibraryPage({
  isOwner,
  onOpenStory,
}: {
  isOwner: boolean;
  onOpenStory: (storyId: string) => void;
}) {
  const [scope, setScope] = useState<StoryVisibility>('shared');
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [tags, setTags] = useState<Tag[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    setError(null);
    try {
      const [cat, tagList] = await Promise.all([getCatalog(scope, { force }), listTags()]);
      setItems(cat.items);
      setTags(tagList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không tải được mục lục.');
    } finally {
      setLoading(false);
    }
  }, [scope]);

  useEffect(() => {
    void load(false);
  }, [load]);

  if (loading) return <div className="nv-card">Đang tải mục lục truyện…</div>;
  if (error) return <div className="nv-card nv-notice-danger">{error}</div>;

  return (
    <LibraryView
      items={items}
      tags={tags}
      isOwner={isOwner}
      scope={scope}
      onScopeChange={setScope}
      onOpenStory={onOpenStory}
      onRefresh={() => void load(true)}
    />
  );
}
