import type { ReaderPrefs, ReaderTheme } from '@novelverse/shared';

interface ReaderSettingsProps {
  prefs: ReaderPrefs;
  onChange: (next: ReaderPrefs) => void;
}

export function ReaderSettings({ prefs, onChange }: ReaderSettingsProps) {
  return (
    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 14 }}>
      <label>
        Nền{' '}
        <select
          value={prefs.theme}
          onChange={(e) => onChange({ ...prefs, theme: e.target.value as ReaderTheme })}
        >
          <option value="light">Sáng</option>
          <option value="sepia">Sepia</option>
          <option value="dark">Tối</option>
        </select>
      </label>
      <label>
        Cỡ chữ{' '}
        <input
          type="number"
          min={12}
          max={32}
          value={prefs.fontSize}
          onChange={(e) => onChange({ ...prefs, fontSize: Number(e.target.value) || 18 })}
          style={{ width: 58 }}
        />
      </label>
      <label>
        Giãn dòng{' '}
        <input
          type="number"
          step={0.1}
          min={1.2}
          max={2.4}
          value={prefs.lineHeight}
          onChange={(e) => onChange({ ...prefs, lineHeight: Number(e.target.value) || 1.7 })}
          style={{ width: 62 }}
        />
      </label>
      <label>
        Font{' '}
        <select
          value={prefs.fontFamily}
          onChange={(e) => onChange({ ...prefs, fontFamily: e.target.value as 'serif' | 'sans' })}
        >
          <option value="serif">Serif</option>
          <option value="sans">Sans</option>
        </select>
      </label>
    </div>
  );
}
