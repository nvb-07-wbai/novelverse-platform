import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogItem } from '@novelverse/shared';
import { createMemoryCatalogCache, getCatalog } from '../../data/catalog.js';
import { LibraryView } from './LibraryPage.js';
import { filterAndSearchCatalog } from './useSearch.js';

afterEach(() => {
  cleanup();
});

function makeItems(count: number): CatalogItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `s-${i + 1}`,
    title: i === 42 ? 'Phàm Nhân Tu Tiên Truyện' : `Truyện Tiên Hiệp Số ${i + 1}`,
    author: i === 42 ? 'Vong Ngữ' : `Tác Giả ${i + 1}`,
    tagIds: i % 2 === 0 ? ['tien-hiep', 'co-dien'] : ['huyen-huyen', 'he-thong'],
    status: 'ongoing',
    chapterCount: 100 + i,
    audioReadyCount: 20,
    updatedAt: `2026-11-${String((i % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
  }));
}

describe('Library & Search (T1.7)', () => {
  it('reads Firestore once when uncached and 0 times on subsequent load with same version (AC-02.1)', async () => {
    const cache = createMemoryCatalogCache();
    const fetchCatalogDoc = vi.fn(async () => ({
      version: 3,
      updatedAt: '2026-11-27T00:00:00.000Z',
      items: makeItems(2),
    }));

    const first = await getCatalog('shared', { cache, fetchCatalogDoc, now: () => 1_000_000 });
    const second = await getCatalog('shared', { cache, fetchCatalogDoc, now: () => 1_010_000 });

    expect(fetchCatalogDoc).toHaveBeenCalledTimes(1);
    expect(first.items).toHaveLength(2);
    expect(second.version).toBe(3);
  });

  it('searches 1000 stories in <= 100ms and filters tags with AND/OR (AC-02.2)', () => {
    const items = makeItems(1000);

    const t0 = performance.now();
    const hits = filterAndSearchCatalog(items, {
      query: 'Phàm Nhân',
      selectedTags: [],
      tagMode: 'AND',
      sortBy: 'updatedAt',
    });
    const elapsedMs = performance.now() - t0;

    expect(elapsedMs).toBeLessThanOrEqual(100);
    expect(hits[0]?.id).toBe('s-43');

    const andHits = filterAndSearchCatalog(items, {
      query: '',
      selectedTags: ['tien-hiep', 'co-dien'],
      tagMode: 'AND',
      sortBy: 'title',
    });
    expect(andHits).toHaveLength(500);

    const noAndHits = filterAndSearchCatalog(items, {
      query: '',
      selectedTags: ['tien-hiep', 'he-thong'],
      tagMode: 'AND',
      sortBy: 'title',
    });
    expect(noAndHits).toHaveLength(0);

    const orHits = filterAndSearchCatalog(items, {
      query: '',
      selectedTags: ['tien-hiep', 'he-thong'],
      tagMode: 'OR',
      sortBy: 'title',
    });
    expect(orHits).toHaveLength(1000);
  });

  it('renders story catalog as a tile grid on the home page', () => {
    const items = makeItems(3);
    render(
      <LibraryView
        items={items}
        tags={[
          { id: 'tien-hiep', name: 'Tiên Hiệp', group: 'genre' },
          { id: 'co-dien', name: 'Cổ Điển', group: 'trope' },
        ]}
        isOwner={false}
        scope="shared"
        onScopeChange={vi.fn()}
        onOpenStory={vi.fn()}
      />,
    );

    expect(screen.getByRole('list', { name: 'Mục lục truyện' })).toBeInTheDocument();
    expect(screen.getByText('Truyện Tiên Hiệp Số 1')).toBeInTheDocument();
  });
});
