import { useState, type ChangeEvent } from 'react';
import { buildImagePrompt, type StudioProject } from '@novelverse/shared';
import { enqueue } from '../../data/jobs.js';

const MAX_IMAGE_BYTES = 700 * 1024;

export async function fileToWebpBase64(file: File): Promise<string> {
  if (file.type && file.type !== 'image/webp' && !file.name.toLowerCase().endsWith('.webp')) {
    throw new Error('Chỉ hỗ trợ ảnh định dạng .webp (tối đa 700 KB).');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Ảnh vượt quá 700 KB. Vui lòng nén lại thành WebP ≤ 700 KB.');
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function VisualStylePanel({ project }: { project: StudioProject }) {
  const [styleHint, setStyleHint] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function uploadCover(e: ChangeEvent<HTMLInputElement>) {
    setErr(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataBase64 = await fileToWebpBase64(file);
      await enqueue('upload_image', { projectId: project.id, asCover: true, dataBase64 });
      setMsg('Đã tải ảnh bìa lên hàng đợi xử lý.');
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Lỗi tải ảnh bìa.');
    }
  }

  return (
    <div className="nv-card" style={{ display: 'grid', gap: 12 }}>
      <h2>Phong cách hình ảnh & Ảnh bìa</h2>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <input
          className="nv-input"
          placeholder="Gợi ý phong cách (tùy chọn, vd: ink wash fantasy)"
          value={styleHint}
          onChange={(e) => setStyleHint(e.target.value)}
        />
        <button
          type="button"
          className="nv-btn nv-btn-primary"
          onClick={() =>
            void enqueue('studio_visual_bible', {
              projectId: project.id,
              ...(styleHint.trim() ? { styleHint: styleHint.trim() } : {}),
            }).then(() => setMsg('Đã tạo job Visual Bible.'))
          }
        >
          Tạo Visual Bible
        </button>
        <button
          type="button"
          className="nv-btn"
          onClick={() =>
            void enqueue('studio_cover_prompts', { projectId: project.id }).then(() =>
              setMsg('Đã tạo job gợi ý ảnh bìa.'),
            )
          }
        >
          Gợi ý prompt ảnh bìa
        </button>
      </div>

      {project.visualStyle && (
        <div style={{ fontSize: 13, padding: 10, border: '1px solid var(--nv-border)', borderRadius: 8 }}>
          <strong>Style:</strong> {project.visualStyle.style_prompt}
          <div>
            <strong>Negative:</strong> {project.visualStyle.negative_prompt}
          </div>
          <div>
            <strong>Character cards:</strong> {project.characterCards.length}
          </div>
        </div>
      )}

      {project.coverPrompts && project.coverPrompts.length > 0 && (
        <div style={{ display: 'grid', gap: 8 }}>
          <strong>Ý tưởng ảnh bìa (tỷ lệ 2:3):</strong>
          {(project.coverPrompts ?? []).map((opt, idx) => {
            const built = buildImagePrompt({
              visualStyle: project.visualStyle,
              characters: project.characterCards,
              characterIds: opt.character_ids,
              scene: opt.scene,
              aspect: '2:3',
            });
            return (
              <div key={idx} style={{ padding: 10, border: '1px solid var(--nv-border)', borderRadius: 8 }}>
                <div>
                  <strong>Phương án {idx + 1}:</strong> {opt.note}
                </div>
                <code style={{ display: 'block', fontSize: 12, marginTop: 4, whiteSpace: 'pre-wrap' }}>
                  {built.prompt}
                </code>
                <button
                  type="button"
                  className="nv-btn"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    void navigator.clipboard?.writeText(`${built.prompt}\nNegative: ${built.negativePrompt}`);
                    setMsg(`Đã sao chép prompt bìa #${idx + 1}.`);
                  }}
                >
                  Copy prompt bìa
                </button>
              </div>
            );
          })}
        </div>
      )}

      <label style={{ display: 'grid', gap: 6 }}>
        <span>Tải ảnh bìa WebP (≤ 700 KB){project.coverAssetId ? ` · Đã có: ${project.coverAssetId}` : ''}</span>
        <input type="file" accept="image/webp,.webp" onChange={(e) => void uploadCover(e)} />
      </label>

      {msg && <div style={{ color: 'var(--nv-muted)', fontSize: 13 }}>{msg}</div>}
      {err && <div style={{ color: 'var(--nv-danger)', fontSize: 13 }}>{err}</div>}
    </div>
  );
}
