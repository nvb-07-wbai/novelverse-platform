export interface BundlePart {
  chapterNo: number;
  startSec: number;
  durationSec: number;
}

export function buildBundle(
  items: readonly { chapterNo: number; blob: Blob; durationSec: number }[],
): { blob: Blob; parts: BundlePart[] } {
  const parts: BundlePart[] = [];
  let cursor = 0;

  for (const item of items) {
    parts.push({
      chapterNo: item.chapterNo,
      startSec: cursor,
      durationSec: item.durationSec,
    });
    cursor += item.durationSec;
  }

  return {
    blob: new Blob(
      items.map((i) => i.blob),
      { type: 'audio/mpeg' },
    ),
    parts,
  };
}

export function chapterAt(parts: readonly BundlePart[], t: number): BundlePart | undefined {
  if (parts.length === 0) return undefined;
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    const part = parts[i]!;
    if (t >= part.startSec) return part;
  }
  return parts[0];
}
