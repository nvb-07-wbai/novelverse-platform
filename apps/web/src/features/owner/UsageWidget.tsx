import { useEffect, useState } from 'react';
import type { AiUsageDaily } from '@novelverse/shared';
import { getSettingsAi } from '../../data/settings.js';
import { getTodayAiUsage } from '../../data/usage.js';

export function UsageWidget() {
  const [usage, setUsage] = useState<AiUsageDaily | null>(null);
  const [budget, setBudget] = useState<number>(250_000);

  useEffect(() => {
    void Promise.all([getTodayAiUsage(), getSettingsAi()]).then(([u, s]) => {
      setUsage(u);
      setBudget(s.dailyTokenBudget);
    });
  }, []);

  const used = usage?.totalTokens ?? 0;
  const pct = budget > 0 ? Math.min(100, Math.round((used / budget) * 100)) : 0;
  const color = pct >= 100 ? 'var(--nv-danger)' : pct >= 80 ? 'var(--nv-warn)' : 'var(--nv-ok)';

  return (
    <div style={{ fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', border: '1px solid var(--nv-border)', borderRadius: 999 }}>
      <span style={{ width: 8, height: 8, borderRadius: '50%', background: color }} />
      <span>
        AI hôm nay: {used.toLocaleString('vi-VN')} / {budget.toLocaleString('vi-VN')} tok (${(usage?.totalCostUsd ?? 0).toFixed(4)})
      </span>
    </div>
  );
}
