import { describe, expect, it } from 'vitest';
import { buildCatalog } from './catalog.js';
import type { Story } from './schemas/story.js';

function makeStory(idx: number, visibility: 'shared' | 'private'): Story {
  return {
    id: `story-${idx}`,
    title: `Truyện thử nghiệm số ${idx} với tiêu đề tương đối dài để kiểm tra kích thước`,
    author: `Tác giả ${idx}`,
    description: 'Mô tả truyện không nằm trong catalog',
    status: 'ongoing',
    origin: 'uploaded',
    visibility,
    language: 'vi',
    sourceLanguage: 'vi',
    coverAssetId: `asset-cover-${idx}-drive-file-identifier`,
    sources: [],
    tags: [
      { id: 'tien-hiep', aiSuggested: false, approved: true },
      { id: 'huyen-huyen', aiSuggested: false, approved: true },
      { id: 'he-thong', aiSuggested: false, approved: true },
      { id: 'vo-dich-luu', aiSuggested: false, approved: true },
      { id: 'nhe-nhang', aiSuggested: false, approved: true },
      { id: 'pending-ai', aiSuggested: true, approved: false },
    ],
    chapterCount: 120,
    audioReadyCount: 30,
    createdAt: '2026-11-27T00:00:00.000Z',
    updatedAt: '2026-11-27T00:00:00.000Z',
  };
}

describe('buildCatalog (T1.1)', () => {
  it('excludes private stories when building shared catalog (AC-02.3)', () => {
    const stories = [makeStory(1, 'shared'), makeStory(2, 'private'), makeStory(3, 'shared')];
    const parts = buildCatalog(stories, 'shared');
    expect(parts).toHaveLength(1);
    expect(parts[0]?.items.map((i) => i.id)).toEqual(['story-1', 'story-3']);
    expect(parts[0]?.items[0]?.tagIds).toEqual([
      'tien-hiep',
      'huyen-huyen',
      'he-thong',
      'vo-dich-luu',
      'nhe-nhang',
    ]);
  });

  it('splits 3000 stories into multiple chunks each <= 900 KB', () => {
    const stories = Array.from({ length: 3000 }, (_, i) => makeStory(i + 1, 'shared'));
    const parts = buildCatalog(stories, 'shared', 5);
    expect(parts.length).toBeGreaterThanOrEqual(2);
    const enc = new TextEncoder();
    for (const part of parts) {
      expect(part.version).toBe(5);
      expect(enc.encode(JSON.stringify(part)).length).toBeLessThanOrEqual(900 * 1024);
    }
    const totalItems = parts.reduce((acc, p) => acc + p.items.length, 0);
    expect(totalItems).toBe(3000);
  });
});
