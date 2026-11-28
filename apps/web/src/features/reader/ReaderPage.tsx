import { useEffect, useRef, useState } from 'react';
import type { ReaderPrefs } from '@novelverse/shared';
import { getProgress, saveProgress } from '../../data/progress.js';
import { getAsset, getChapter, getStory } from '../../data/stories.js';
import { getText, putText } from '../../storage/cache.js';
import { downloadBlob, downloadText } from '../../storage/drive.js';
import { WebSpeechControls } from '../player/webSpeech.js';
import { ReaderSettings } from './ReaderSettings.js';

interface ReaderViewProps {
  storyTitle: string;
  chapterNo: number;
  chapterTitle: string;
  text: string;
  illustrationUrls?: string[];
  hasReadyAudio?: boolean;
  hasPrev: boolean;
  hasNext: boolean;
  initialScrollRatio: number;
  onNavigateChapter: (no: number) => void;
  onBackToStory: () => void;
  onSaveProgress: (scrollRatio: number) => Promise<void>;
}

const THEME_STYLES: Record<ReaderPrefs['theme'], { background: string; color: string }> = {
  light: { background: '#ffffff', color: '#171a21' },
  sepia: { background: '#f4ecd8', color: '#3b2f20' },
  dark: { background: '#14171c', color: '#e4e7ec' },
};

function currentScrollRatio(): number {
  const doc = document.documentElement;
  const max = Math.max(1, doc.scrollHeight - window.innerHeight);
  return Math.max(0, Math.min(1, window.scrollY / max));
}

export function ReaderView({
  storyTitle,
  chapterNo,
  chapterTitle,
  text,
  illustrationUrls = [],
  hasReadyAudio = true,
  hasPrev,
  hasNext,
  initialScrollRatio,
  onNavigateChapter,
  onBackToStory,
  onSaveProgress,
}: ReaderViewProps) {
  const [prefs, setPrefs] = useState<ReaderPrefs>({
    theme: 'light',
    fontSize: 18,
    lineHeight: 1.7,
    fontFamily: 'serif',
  });

  const saveRef = useRef(onSaveProgress);
  saveRef.current = onSaveProgress;

  useEffect(() => {
    if (initialScrollRatio > 0) {
      const max = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      window.scrollTo({ top: Math.round(max * initialScrollRatio) });
    }
  }, [initialScrollRatio, chapterNo]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        void saveRef.current(currentScrollRatio());
      }, 5000);
    };
    const flush = () => {
      if (timer) clearTimeout(timer);
      void saveRef.current(currentScrollRatio());
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [chapterNo]);

  const themeStyle = THEME_STYLES[prefs.theme];

  return (
    <article
      className="nv-card"
      style={{
        ...themeStyle,
        maxWidth: 740,
        margin: '0 auto',
        fontFamily: prefs.fontFamily === 'serif' ? 'Georgia, Cambria, serif' : 'system-ui, sans-serif',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <button type="button" className="nv-btn" onClick={onBackToStory}>
          ← {storyTitle}
        </button>
        <ReaderSettings prefs={prefs} onChange={setPrefs} />
      </div>

      <h1 style={{ marginTop: 8 }}>{chapterTitle}</h1>
      <WebSpeechControls text={text} hasReadyAudio={hasReadyAudio} />

      {illustrationUrls.length > 0 && (
        <div style={{ display: 'grid', gap: 10, margin: '12px 0' }}>
          {illustrationUrls.map((url, idx) => (
            <img
              key={url}
              src={url}
              alt={`Minh họa chương ${chapterNo} #${idx + 1}`}
              style={{ width: '100%', maxHeight: 460, objectFit: 'contain', borderRadius: 8 }}
            />
          ))}
        </div>
      )}

      <div
        style={{
          whiteSpace: 'pre-wrap',
          fontSize: prefs.fontSize,
          lineHeight: prefs.lineHeight,
        }}
      >
        {text}
      </div>

      <nav style={{ display: 'flex', justifyContent: 'space-between', marginTop: 28, gap: 12 }}>
        <button
          type="button"
          className="nv-btn"
          disabled={!hasPrev}
          onClick={() => onNavigateChapter(chapterNo - 1)}
        >
          ← Chương trước
        </button>
        <button
          type="button"
          className="nv-btn nv-btn-primary"
          disabled={!hasNext}
          onClick={() => onNavigateChapter(chapterNo + 1)}
        >
          Chương sau →
        </button>
      </nav>
    </article>
  );
}

export function ReaderPage({
  storyId,
  chapterNo,
  onNavigateChapter,
  onBackToStory,
}: {
  storyId: string;
  chapterNo: number;
  onNavigateChapter: (no: number) => void;
  onBackToStory: () => void;
}) {
  const [data, setData] = useState<{
    storyTitle: string;
    chapterCount: number;
    chapterTitle: string;
    hasReadyAudio: boolean;
    text: string;
    illustrationUrls: string[];
    initialRatio: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const objectUrls: string[] = [];
    async function load() {
      setError(null);
      setData(null);
      try {
        const [story, chapter, prog] = await Promise.all([
          getStory(storyId),
          getChapter(storyId, chapterNo),
          getProgress(storyId),
        ]);
        if (!story || !chapter) throw new Error('Không tìm thấy chương.');
        if (!chapter.textAssetId) throw new Error('Chương này chưa có văn bản.');

        let text = await getText(chapter.textAssetId).catch(() => null);
        if (text === null) {
          const asset = await getAsset(chapter.textAssetId);
          if (!asset) throw new Error('Thiếu thông tin tệp chương.');
          text = await downloadText(asset.driveFileId);
          await putText(chapter.textAssetId, text).catch(() => undefined);
        }

        const illustrationUrls: string[] = [];
        for (const illId of chapter.illustrationAssetIds ?? []) {
          const illAsset = await getAsset(illId);
          if (!illAsset) continue;
          const mime = illAsset.mime === 'image/jpeg' ? 'image/jpeg' : 'image/webp';
          const blob = await downloadBlob(illAsset.driveFileId, mime).catch(() => null);
          if (blob && typeof URL.createObjectURL === 'function') {
            const u = URL.createObjectURL(blob);
            objectUrls.push(u);
            illustrationUrls.push(u);
          }
        }

        if (cancelled) return;
        setData({
          storyTitle: story.title,
          chapterCount: story.chapterCount,
          chapterTitle: chapter.title,
          hasReadyAudio: chapter.audio.status === 'ready',
          text,
          illustrationUrls,
          initialRatio: prog?.chapterNo === chapterNo ? prog.scrollRatio : 0,
        });
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Lỗi tải chương.');
      }
    }
    void load();
    return () => {
      cancelled = true;
      if (typeof URL.revokeObjectURL === 'function') {
        for (const u of objectUrls) URL.revokeObjectURL(u);
      }
    };
  }, [storyId, chapterNo]);

  if (error) return <div className="nv-card nv-notice-danger">{error}</div>;
  if (!data) return <div className="nv-card">Đang tải nội dung chương…</div>;

  return (
    <ReaderView
      storyTitle={data.storyTitle}
      chapterNo={chapterNo}
      chapterTitle={data.chapterTitle}
      text={data.text}
      illustrationUrls={data.illustrationUrls}
      hasReadyAudio={data.hasReadyAudio}
      hasPrev={chapterNo > 1}
      hasNext={chapterNo < data.chapterCount}
      initialScrollRatio={data.initialRatio}
      onNavigateChapter={onNavigateChapter}
      onBackToStory={onBackToStory}
      onSaveProgress={(scrollRatio) =>
        saveProgress({ storyId, chapterNo, mode: 'read', scrollRatio, positionSec: 0 })
      }
    />
  );
}
