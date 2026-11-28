import type { Catalog, CatalogItem } from './schemas/catalog.js';
import type { Story, StoryVisibility } from './schemas/story.js';

const MAX_CATALOG_BYTES = 900 * 1024;
const encoder = new TextEncoder();

function toCatalogItem(story: Story): CatalogItem {
  return {
    id: story.id,
    title: story.title,
    author: story.author,
    tagIds: story.tags.filter((t) => t.approved || !t.aiSuggested).map((t) => t.id),
    status: story.status,
    ...(story.coverAssetId ? { coverAssetId: story.coverAssetId } : {}),
    chapterCount: story.chapterCount,
    audioReadyCount: story.audioReadyCount,
    updatedAt: story.updatedAt,
  };
}

function jsonByteLength(value: unknown): number {
  return encoder.encode(JSON.stringify(value)).length;
}

export function buildCatalog(
  stories: readonly Story[],
  scope: StoryVisibility,
  version = 1,
  updatedAt: string = new Date().toISOString(),
): Catalog[] {
  const items = stories.filter((s) => s.visibility === scope).map(toCatalogItem);
  if (items.length === 0) {
    return [{ version, updatedAt, items: [] }];
  }

  const chunks: Catalog[] = [];
  let current: CatalogItem[] = [];
  const shellBytes = jsonByteLength({ version, updatedAt, items: [] });
  let runningBytes = shellBytes;

  for (const item of items) {
    const itemBytes = jsonByteLength(item) + (current.length > 0 ? 1 : 0);
    if (current.length > 0 && runningBytes + itemBytes > MAX_CATALOG_BYTES) {
      chunks.push({ version, updatedAt, items: current });
      current = [item];
      runningBytes = shellBytes + jsonByteLength(item);
    } else {
      current.push(item);
      runningBytes += itemBytes;
    }
  }
  if (current.length > 0) {
    chunks.push({ version, updatedAt, items: current });
  }
  return chunks;
}
