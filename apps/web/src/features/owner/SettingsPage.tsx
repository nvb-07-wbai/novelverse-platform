import { useEffect, useState, type FormEvent } from 'react';
import { SettingsAiSchema, SettingsTtsSchema, type SettingsAi, type SettingsTts } from '@novelverse/shared';
import { getSettingsAi, getSettingsTts, saveSettingsAi, saveSettingsTts } from '../../data/settings.js';
import { UsageWidget } from './UsageWidget.js';

export function SettingsPage() {
  const [tts, setTts] = useState<SettingsTts | null>(null);
  const [ai, setAi] = useState<SettingsAi | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    void Promise.all([getSettingsTts(), getSettingsAi()]).then(([t, a]) => {
      setTts(t);
      setAi(a);
    });
  }, []);

  if (!tts || !ai) return <div className="nv-card">Đang tải cài đặt…</div>;

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setStatus(null);
    try {
      await saveSettingsTts(SettingsTtsSchema.parse(tts));
      await saveSettingsAi(SettingsAiSchema.parse(ai));
      setStatus('Đã lưu cấu hình.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Cấu hình không hợp lệ.');
    }
  }

  return (
    <section className="nv-card" style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <h1 style={{ margin: 0 }}>Cài đặt hệ thống</h1>
        <UsageWidget />
      </div>

      {ai.freeTierWarning && (
        <p className="nv-notice nv-notice-warn">
          Cảnh báo bản miễn phí Gemini (SEC-60): nội dung gửi lên có thể được Google dùng để cải thiện sản phẩm và người đánh giá có thể đọc.
        </p>
      )}

      <form onSubmit={handleSave} style={{ display: 'grid', gap: 12 }}>
        <h3>Giọng đọc TTS</h3>
        <label>
          Prefetch Owner:{' '}
          <input type="number" value={tts.prefetchOwner} onChange={(e) => setTts({ ...tts, prefetchOwner: Number(e.target.value) })} />
        </label>
        <label>
          Prefetch Reader:{' '}
          <input type="number" value={tts.prefetchReader} onChange={(e) => setTts({ ...tts, prefetchReader: Number(e.target.value) })} />
        </label>
        <label>
          Hạn mức TTS Reader/ngày:{' '}
          <input type="number" value={tts.readerDailyTtsQuota} onChange={(e) => setTts({ ...tts, readerDailyTtsQuota: Number(e.target.value) })} />
        </label>
        <label>
          <input type="checkbox" checked={tts.gpuOnlyWhenCharging} onChange={(e) => setTts({ ...tts, gpuOnlyWhenCharging: e.target.checked })} />{' '}
          Chỉ dùng GPU khi cắm sạc
        </label>

        <h3>Cổng AI & Ngân sách</h3>
        <label>
          Ngân sách token/ngày:{' '}
          <input type="number" value={ai.dailyTokenBudget} onChange={(e) => setAi({ ...ai, dailyTokenBudget: Number(e.target.value) })} />
        </label>
        <div>
          <button type="submit" className="nv-btn nv-btn-primary">Lưu cài đặt</button>
        </div>
        {status && <p className="nv-notice">{status}</p>}
      </form>
    </section>
  );
}
