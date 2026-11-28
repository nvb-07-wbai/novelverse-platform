import { useState, type FormEvent } from 'react';
import { BibleEntryKindSchema, slugify, type BibleEntry, type BibleEntryKind } from '@novelverse/shared';
import { SafeMarkdown } from '../../components/SafeMarkdown.js';
import { saveBibleEntry } from '../../data/studio.js';

interface BibleEditorProps {
  projectId: string;
  entries: BibleEntry[];
  hasChapters: boolean;
  onRefresh: () => Promise<void>;
}

const KINDS = BibleEntryKindSchema.options;

export function BibleEditor({ projectId, entries, hasChapters, onRefresh }: BibleEditorProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [newKind, setNewKind] = useState<BibleEntryKind>('hard_rule');
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newAlways, setNewAlways] = useState(true);

  async function setState(entry: BibleEntry, suggestionState: BibleEntry['suggestionState']) {
    await saveBibleEntry(projectId, {
      ...entry,
      suggestionState,
    });
    await onRefresh();
  }

  async function acceptAllPending() {
    for (const e of entries) {
      if (e.suggestionState === 'pending') {
        await saveBibleEntry(projectId, { ...e, suggestionState: 'kept' });
      }
    }
    await onRefresh();
  }

  async function saveEdit(entry: BibleEntry) {
    await saveBibleEntry(projectId, {
      ...entry,
      title: draftTitle.trim() || entry.title,
      body: draftBody.trim() || entry.body,
      suggestionState: 'edited',
    });
    setEditingId(null);
    await onRefresh();
  }

  async function handleAdd(e: FormEvent) {
    e.preventDefault();
    if (!newTitle.trim() || !newBody.trim()) return;
    await saveBibleEntry(projectId, {
      id: `${slugify(newTitle) || 'bible'}-${Date.now().toString(36)}`,
      kind: newKind,
      title: newTitle.trim(),
      body: newBody.trim(),
      keys: [],
      alwaysInclude: newAlways || newKind === 'hard_rule',
      suggestionState: 'kept',
      version: 0,
    });
    setNewTitle('');
    setNewBody('');
    await onRefresh();
  }

  const pendingCount = entries.filter((e) => e.suggestionState === 'pending').length;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {hasChapters && (
        <div style={{ padding: 10, borderRadius: 8, border: '1px solid var(--nv-warn)' }}>
          Lưu ý: Project đã có chương được viết. Sửa World Bible lúc này có thể làm các chương cũ lệch canon; hãy dùng kiểm tra lại nếu cần.
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2>World Bible ({entries.length} mục)</h2>
        {pendingCount > 0 && (
          <button type="button" className="nv-btn nv-btn-primary" onClick={() => void acceptAllPending()}>
            Giữ tất cả ({pendingCount} gợi ý mới)
          </button>
        )}
      </div>

      <form onSubmit={(e) => void handleAdd(e)} className="nv-card" style={{ display: 'grid', gap: 8 }}>
        <strong>Thêm mục World Bible</strong>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="nv-input"
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as BibleEntryKind)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <input type="checkbox" checked={newAlways} onChange={(e) => setNewAlways(e.target.checked)} />
            Luôn chèn vào prompt
          </label>
        </div>
        <input
          className="nv-input"
          placeholder="Tiêu đề mục (vd: Luật cứng: Không hồi sinh)"
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
        />
        <textarea
          className="nv-input"
          rows={3}
          placeholder="Mô tả chi tiết..."
          value={newBody}
          onChange={(e) => setNewBody(e.target.value)}
        />
        <button type="submit" className="nv-btn nv-btn-primary">
          Thêm vào Bible
        </button>
      </form>

      {entries.map((entry) => (
        <div key={entry.id} className="nv-card" style={{ display: 'grid', gap: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div>
              <strong>{entry.title}</strong>{' '}
              <small style={{ color: 'var(--nv-muted)' }}>
                [{entry.kind}] · v{entry.version} · {entry.suggestionState}
                {entry.alwaysInclude ? ' · alwaysInclude' : ''}
              </small>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {entry.suggestionState !== 'kept' && (
                <button type="button" className="nv-btn" onClick={() => void setState(entry, 'kept')}>
                  Giữ (Keep)
                </button>
              )}
              <button
                type="button"
                className="nv-btn"
                onClick={() => {
                  setEditingId(entry.id);
                  setDraftTitle(entry.title);
                  setDraftBody(entry.body);
                }}
              >
                Sửa
              </button>
              {entry.suggestionState !== 'dropped' && (
                <button type="button" className="nv-btn" onClick={() => void setState(entry, 'dropped')}>
                  Bỏ (Drop)
                </button>
              )}
            </div>
          </div>

          {editingId === entry.id ? (
            <div style={{ display: 'grid', gap: 8 }}>
              <input className="nv-input" value={draftTitle} onChange={(e) => setDraftTitle(e.target.value)} />
              <textarea
                className="nv-input"
                rows={4}
                value={draftBody}
                onChange={(e) => setDraftBody(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="button" className="nv-btn nv-btn-primary" onClick={() => void saveEdit(entry)}>
                  Lưu sửa đổi (v{entry.version + 1})
                </button>
                <button type="button" className="nv-btn" onClick={() => setEditingId(null)}>
                  Hủy
                </button>
              </div>
            </div>
          ) : (
            <SafeMarkdown content={entry.body} />
          )}
        </div>
      ))}
    </div>
  );
}
