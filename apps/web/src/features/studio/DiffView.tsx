import DiffMatchPatch from 'diff-match-patch';
import { useMemo } from 'react';

export function DiffView({ oldText, newText }: { oldText: string; newText: string }) {
  const parts = useMemo(() => {
    const Dmp = DiffMatchPatch.diff_match_patch ?? DiffMatchPatch;
    const dmp = new Dmp();
    const diffs = dmp.diff_main(oldText, newText);
    dmp.diff_cleanupSemantic(diffs);
    return diffs;
  }, [oldText, newText]);

  return (
    <div
      style={{
        whiteSpace: 'pre-wrap',
        lineHeight: 1.6,
        padding: 10,
        border: '1px solid var(--nv-border)',
        borderRadius: 8,
        fontSize: 14,
      }}
    >
      {parts.map(([op, text], idx) => {
        if (op === 1) {
          return (
            <ins key={idx} style={{ background: 'rgba(16, 185, 129, 0.22)', textDecoration: 'none' }}>
              {text}
            </ins>
          );
        }
        if (op === -1) {
          return (
            <del key={idx} style={{ background: 'rgba(239, 68, 68, 0.22)' }}>
              {text}
            </del>
          );
        }
        return <span key={idx}>{text}</span>;
      })}
    </div>
  );
}
