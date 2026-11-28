import { useEffect, useState } from 'react';
import type { Chapter, Progress, ShelfStatus, Story } from '@novelverse/shared';
import { getProgress, setShelf } from '../../data/progress.js';
import { getStory, listChapters } from '../../data/stories.js';

interface StoryPageProps {
  storyId: string;
  isOwner?: boolean;
  onReadChapter: (storyId: string, chapterNo: number) => void;
  onListenChapter?: (
    storyId: string,
    storyTitle: string,
    chapterNo: number,
    chapters: Chapter[],
    atSec?: number,
  ) => void;
  onGenerateAudioRange?: (storyId: string, from: number, to: number) => Promise<void>;
  onBack: () => void;
}

const PAGE_SIZE = 100;

export function StoryPage({
  storyId,
  isOwner = false,
  onReadChapter,
  onListenChapter,
  onGenerateAudioRange,
  onBack,
}: StoryPageProps) {
  const [story, setStory] = useState<Story | null>(null);
  const [chapters, setChapters] = useState<Chapter[]>([]);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [pageFrom, setPageFrom] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [s, chs, prog] = await Promise.all([
          getStory(storyId),
          listChapters(storyId, { from: pageFrom, size: PAGE_SIZE }),
          getProgress(storyId),
        ]);
        if (cancelled) return;
        setStory(s);
        setChapters(chs);
        setProgress(prog);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Không tải được truyện.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [storyId, pageFrom]);

  if (loading) return <div className="nv-card">Đang tải thông tin truyện…</div>;
  if (error || !story) return <div className="nv-card nv-notice-danger">{error ?? 'Không tìm thấy truyện.'}</div>;

  const resumeNo = progress?.chapterNo ?? 1;

  return (
    <section style={{ display: 'grid', gap: 16 }}>
      <div className="nv-card">
        <button type="button" className="nv-btn" onClick={onBack} style={{ marginBottom: 12 }}>
          ← Quay lại mục lục
        </button>
        <h1 style={{ margin: '4px 0' }}>{story.title}</h1>
        <p style={{ margin: '4px 0', color: 'var(--nv-ink-muted)' }}>
          Tác giả: {story.author} · {story.chapterCount} chương · {story.audioReadyCount} audio
        </p>
        {story.description && <p style={{ whiteSpace: 'pre-wrap' }}>{story.description}</p>}

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 12 }}>
          <button
            type="button"
            className="nv-btn nv-btn-primary"
            onClick={() => onReadChapter(storyId, resumeNo)}
          >
            {progress ? `Đọc tiếp (Chương ${resumeNo})` : 'Đọc từ đầu'}
          </button>
          {onListenChapter && (
            <button
              type="button"
              className="nv-btn"
              onClick={() => {
                const resumeAtSec =
                  progress?.mode === 'listen' && progress.chapterNo === resumeNo ? progress.positionSec : 0;
                onListenChapter(storyId, story.title, resumeNo, chapters, resumeAtSec);
              }}
            >
              Nghe từ chương {resumeNo}
            </button>
          )}
          {isOwner && onGenerateAudioRange && chapters.length > 0 && (
            <button
              type="button"
              className="nv-btn"
              onClick={() => void onGenerateAudioRange(storyId, chapters[0]!.no, chapters.at(-1)!.no)}
            >
              Tạo audio trang này
            </button>
          )}
          <select
            aria-label="Lưu tủ truyện"
            defaultValue=""
            onChange={(e) => {
              const status = e.target.value as ShelfStatus | '';
              if (status) void setShelf(storyId, { status });
            }}
            style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid var(--nv-border)' }}
          >
            <option value="" disabled>
              Thêm vào tủ truyện…
            </option>
            <option value="reading">Đang đọc</option>
            <option value="later">Đọc sau</option>
            <option value="done">Đã xong</option>
            <option value="dropped">Ngưng đọc</option>
          </select>
        </div>
      </div>

      <div className="nv-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ margin: 0 }}>Mục lục ({pageFrom}–{pageFrom + chapters.length - 1})</h2>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="nv-btn"
              disabled={pageFrom <= 1}
              onClick={() => setPageFrom((p) => Math.max(1, p - PAGE_SIZE))}
            >
              Trang trước
            </button>
            <button
              type="button"
              className="nv-btn"
              disabled={chapters.length < PAGE_SIZE}
              onClick={() => setPageFrom((p) => p + PAGE_SIZE)}
            >
              Trang sau
            </button>
          </div>
        </div>

        <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
          {chapters.map((ch) => (
            <li key={ch.no}>
              <button
                type="button"
                className="nv-btn"
                style={{ width: '100%', justifyContent: 'space-between' }}
                disabled={ch.state === 'locked' || ch.state === 'missing'}
                onClick={() => onReadChapter(storyId, ch.no)}
              >
                <span>{ch.title}</span>
                <span style={{ fontSize: 12, color: 'var(--nv-ink-muted)' }}>
                  {ch.state === 'locked' ? 'Đã khóa' : ch.audio.status === 'ready' ? 'Có audio' : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
