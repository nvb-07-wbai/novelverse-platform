import { useState, type ChangeEvent } from 'react';
import { buildImagePrompt, type StudioChapter, type StudioProject } from '@novelverse/shared';
import { enqueue } from '../../data/jobs.js';
import { fileToWebpBase64 } from './VisualStylePanel.js';

export function ImagePromptsTab({
  project,
  chapters,
}: {
  project: StudioProject;
  chapters: StudioChapter[];
}) {
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function uploadIllustration(chapterNo: number, e: ChangeEvent<HTMLInputElement>) {
    setErr(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataBase64 = await fileToWebpBase64(file);
      await enqueue('upload_image', {
        projectId: project.id,
        chapterNo,
        asCover: false,
        dataBase64,
      });
      setMsg(`Đã tải minh họa cho chương ${chapterNo}.`);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi tải ảnh minh họa.');
    }
  }

  const withPrompts = chapters.filter((c) => c.imagePrompts.length > 0);

  return (
    <div className="nv-card" style={{ display: 'grid', gap: 10 }}>
      <h2>Prompt ảnh & Minh họa theo chương</h2>
      {!project.imagePromptsEnabled && (
        <p style={{ color: 'var(--nv-muted)', margin: 0 }}>
          Chế độ tự động sinh prompt ảnh theo chương đang tắt (có thể bật ở phần đầu Project). Bạn vẫn có thể tải ảnh minh họa WebP trực tiếp.
        </p>
      )}
      {msg && <div style={{ fontSize: 13, color: 'var(--nv-muted)' }}>{msg}</div>}
      {err && <div style={{ fontSize: 13, color: 'var(--nv-danger)' }}>{err}</div>}

      {chapters.map((ch) => (
        <div key={ch.no} style={{ border: '1px solid var(--nv-border)', padding: 10, borderRadius: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <strong>
              Chương {ch.no}: {ch.title} ({ch.illustrationAssetIds.length} ảnh)
            </strong>
            <label style={{ fontSize: 13 }}>
              Upload minh họa (.webp ≤ 700 KB){' '}
              <input
                type="file"
                accept="image/webp,.webp"
                onChange={(e) => void uploadIllustration(ch.no, e)}
              />
            </label>
          </div>
          {ch.imagePrompts.map((p, idx) => {
            const built = buildImagePrompt({
              visualStyle: project.visualStyle,
              characters: project.characterCards,
              characterIds: p.characterIds,
              scene: p.scene,
              aspect: p.aspect,
            });
            return (
              <div key={idx} style={{ marginTop: 8, paddingTop: 8, borderTop: '1px dashed var(--nv-border)' }}>
                <code style={{ display: 'block', fontSize: 12, whiteSpace: 'pre-wrap' }}>{built.prompt}</code>
                <button
                  type="button"
                  className="nv-btn"
                  style={{ marginTop: 4 }}
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${built.prompt}\nNegative: ${built.negativePrompt}`);
                    setMsg(`Đã copy prompt chương ${ch.no} #${idx + 1}.`);
                  }}
                >
                  Copy prompt
                </button>
              </div>
            );
          })}
        </div>
      ))}

      {withPrompts.length === 0 && chapters.length === 0 && (
        <p style={{ color: 'var(--nv-muted)' }}>Chưa có chương nào.</p>
      )}
    </div>
  );
}
