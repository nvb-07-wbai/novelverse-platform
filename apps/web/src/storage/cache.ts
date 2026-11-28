import Dexie, { type EntityTable } from 'dexie';
import type { CatalogItem, StoryVisibility } from '@novelverse/shared';

interface TextRow {
  assetId: string;
  text: string;
  updatedAt: number;
}

interface AudioRow {
  assetId: string;
  blob: Blob;
  bytes: number;
  pinned: boolean;
  lastUsedAt: number;
}

export interface CatalogCacheRow {
  scope: StoryVisibility;
  version: number;
  updatedAt: string;
  items: CatalogItem[];
  cachedAt: number;
}

class NovelVerseCacheDb extends Dexie {
  texts!: EntityTable<TextRow, 'assetId'>;
  audios!: EntityTable<AudioRow, 'assetId'>;
  catalogs!: EntityTable<CatalogCacheRow, 'scope'>;

  constructor() {
    super('novelverse-cache');
    this.version(1).stores({
      texts: 'assetId, updatedAt',
      audios: 'assetId, lastUsedAt, pinned',
      catalogs: 'scope, version, cachedAt',
    });
  }
}

let dbInstance: NovelVerseCacheDb | undefined;

function getCacheDb(): NovelVerseCacheDb {
  if (!dbInstance) dbInstance = new NovelVerseCacheDb();
  return dbInstance;
}

export async function getText(assetId: string): Promise<string | null> {
  const row = await getCacheDb().texts.get(assetId);
  return row?.text ?? null;
}

export async function putText(assetId: string, text: string): Promise<void> {
  await getCacheDb().texts.put({ assetId, text, updatedAt: Date.now() });
}

export async function getAudio(assetId: string): Promise<Blob | null> {
  const db = getCacheDb();
  const row = await db.audios.get(assetId);
  if (!row) return null;
  await db.audios.update(assetId, { lastUsedAt: Date.now() });
  return row.blob;
}

export async function evictAudioLru(maxBytes: number): Promise<void> {
  const db = getCacheDb();
  const rows = await db.audios.orderBy('lastUsedAt').toArray();
  let total = rows.reduce((sum, r) => sum + r.bytes, 0);
  if (total <= maxBytes) return;

  for (const row of rows) {
    if (total <= maxBytes) break;
    if (row.pinned) continue;
    await db.audios.delete(row.assetId);
    total -= row.bytes;
  }
}

export async function pinOnlyAudioAssets(
  keepAssetIds: readonly string[],
  maxBytes = 500 * 1024 * 1024,
): Promise<void> {
  const db = getCacheDb();
  const keep = new Set(keepAssetIds);
  const rows = await db.audios.toArray();
  for (const row of rows) {
    const shouldPin = keep.has(row.assetId);
    if (row.pinned !== shouldPin) {
      await db.audios.update(row.assetId, { pinned: shouldPin });
    }
  }
  await evictAudioLru(maxBytes);
}

export interface AudioCacheOps {
  put: (assetId: string, blob: Blob, pinned: boolean) => Promise<void>;
  evictLru: () => Promise<void>;
}

export async function putAudioWithLruFallback(
  assetId: string,
  blob: Blob,
  pinned: boolean,
  ops: AudioCacheOps,
): Promise<void> {
  try {
    await ops.put(assetId, blob, pinned);
  } catch (err) {
    const isQuota =
      err instanceof Error && (err.name === 'QuotaExceededError' || err.message.includes('Quota'));
    if (!isQuota) throw err;
    await ops.evictLru();
    await ops.put(assetId, blob, pinned);
  }
}

export async function putAudio(
  assetId: string,
  blob: Blob,
  pinned = false,
  maxBytes = 500 * 1024 * 1024,
): Promise<void> {
  const db = getCacheDb();
  const putRow = async (id: string, b: Blob, p: boolean) => {
    await db.audios.put({
      assetId: id,
      blob: b,
      bytes: b.size,
      pinned: p,
      lastUsedAt: Date.now(),
    });
  };
  await putAudioWithLruFallback(assetId, blob, pinned, {
    put: putRow,
    evictLru: () => evictAudioLru(Math.max(0, Math.floor(maxBytes * 0.5))),
  });
  await evictAudioLru(maxBytes);
}

export async function getCachedCatalog(scope: StoryVisibility): Promise<CatalogCacheRow | null> {
  const row = await getCacheDb().catalogs.get(scope);
  return row ?? null;
}

export async function putCachedCatalog(row: CatalogCacheRow): Promise<void> {
  await getCacheDb().catalogs.put(row);
}
