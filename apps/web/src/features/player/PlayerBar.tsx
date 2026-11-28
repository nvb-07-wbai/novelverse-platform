import { useEffect, useState } from 'react';
import type { PlayerController, PlayerSnapshot } from './PlayerController.js';
import type { SleepOption } from './sleepTimer.js';

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function PlayerBar({ controller }: { controller: PlayerController }) {
  const [snap, setSnap] = useState<PlayerSnapshot>(() => controller.getSnapshot());

  useEffect(() => controller.subscribe(() => setSnap(controller.getSnapshot())), [controller]);

  if (!snap.storyId) return null;

  return (
    <aside
      aria-label="Trình phát audio"
      style={{
        position: 'fixed',
        left: 0,
        right: 0,
        bottom: 0,
        background: 'var(--nv-surface)',
        borderTop: '1px solid var(--nv-border)',
        padding: '10px 16px',
        zIndex: 30,
      }}
    >
      <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <strong>{snap.storyTitle}</strong> · Chương {snap.chapterNo}{' '}
          <span style={{ color: 'var(--nv-ink-muted)', fontSize: 13 }}>
            ({formatTime(snap.currentSec)} / {formatTime(snap.totalSec)})
          </span>
          {snap.notice && <div style={{ color: 'var(--nv-warn)', fontSize: 13 }}>{snap.notice}</div>}
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="nv-btn" onClick={() => controller.prev()}>
            ⏮
          </button>
          <button
            type="button"
            className="nv-btn nv-btn-primary"
            onClick={() => (snap.playing ? controller.pause() : void controller.resume())}
          >
            {snap.playing ? 'Tạm dừng' : 'Phát'}
          </button>
          <button type="button" className="nv-btn" onClick={() => controller.next()}>
            ⏭
          </button>
          <select
            aria-label="Tốc độ phát"
            value={snap.rate}
            onChange={(e) => controller.setRate(Number(e.target.value))}
          >
            <option value={0.75}>0.75x</option>
            <option value={1}>1x</option>
            <option value={1.25}>1.25x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>
          <select
            aria-label="Hẹn giờ tắt"
            value={snap.sleep === null ? '' : String(snap.sleep)}
            onChange={(e) => {
              const v = e.target.value;
              const opt: SleepOption =
                v === '' ? null : v === 'chapter' ? 'chapter' : (Number(v) as 15 | 30 | 60);
              controller.setSleep(opt);
            }}
          >
            <option value="">Hẹn giờ: Tắt</option>
            <option value="15">15 phút</option>
            <option value="30">30 phút</option>
            <option value="60">60 phút</option>
            <option value="chapter">Hết chương</option>
          </select>
        </div>
      </div>
    </aside>
  );
}
