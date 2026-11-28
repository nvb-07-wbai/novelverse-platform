import MiniSearch from 'minisearch';
import type { CatalogItem } from '@novelverse/shared';

export interface SearchFilter {
  query: string;
  selectedTags: string[];
  tagMode: 'AND' | 'OR';
  sortBy: 'updatedAt' | 'title';
}

export function filterAndSearchCatalog(
  items: readonly CatalogItem[],
  filter: SearchFilter,
): CatalogItem[] {
  let matched: CatalogItem[];
  const q = filter.query.trim();

  if (q) {
    const index = new MiniSearch<CatalogItem>({
      fields: ['title', 'author'],
      storeFields: ['id'],
      searchOptions: { prefix: true, fuzzy: 0.2 },
    });
    index.addAll(items as CatalogItem[]);
    const results = index.search(q);
    const byId = new Map(items.map((item) => [item.id, item]));
    matched = results
      .map((r) => byId.get(String(r.id)))
      .filter((item): item is CatalogItem => Boolean(item));
  } else {
    matched = [...items];
  }

  if (filter.selectedTags.length > 0) {
    matched = matched.filter((item) =>
      filter.tagMode === 'AND'
        ? filter.selectedTags.every((t) => item.tagIds.includes(t))
        : filter.selectedTags.some((t) => item.tagIds.includes(t)),
    );
  }

  if (!q) {
    matched.sort((a, b) =>
      filter.sortBy === 'title'
        ? a.title.localeCompare(b.title, 'vi')
        : b.updatedAt.localeCompare(a.updatedAt),
    );
  }

  return matched;
}
