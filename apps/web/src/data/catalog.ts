import { collection, doc, getDoc, getDocs } from 'firebase/firestore';
import {
  CatalogSchema,
  TagSchema,
  type Catalog,
  type CatalogItem,
  type StoryVisibility,
  type Tag,
} from '@novelverse/shared';
import { getCachedCatalog, putCachedCatalog, type CatalogCacheRow } from '../storage/cache.js';
import { getFirestoreDb } from './firebase.js';

export interface CatalogCacheAdapter {
  get(scope: StoryVisibility): Promise<CatalogCacheRow | null>;
  put(row: CatalogCacheRow): Promise<void>;
}

const dexieCatalogCache: CatalogCacheAdapter = {
  get: getCachedCatalog,
  put: putCachedCatalog,
};

export function createMemoryCatalogCache(): CatalogCacheAdapter {
  const store = new Map<StoryVisibility, CatalogCacheRow>();
  return {
    async get(scope) {
      return store.get(scope) ?? null;
    },
    async put(row) {
      store.set(row.scope, row);
    },
  };
}

async function fetchCatalogFromFirestore(scope: StoryVisibility): Promise<Catalog> {
  const db = getFirestoreDb();
  const firstSnap = await getDoc(doc(db, 'catalog', scope));
  if (!firstSnap.exists()) {
    return { version: 0, updatedAt: new Date(0).toISOString(), items: [] };
  }
  const first = CatalogSchema.parse(firstSnap.data());
  const allItems: CatalogItem[] = [...first.items];

  for (let idx = 2; idx <= 20; idx += 1) {
    const nextSnap = await getDoc(doc(db, 'catalog', `${scope}_${idx}`));
    if (!nextSnap.exists()) break;
    const chunk = CatalogSchema.parse(nextSnap.data());
    allItems.push(...chunk.items);
  }

  return { version: first.version, updatedAt: first.updatedAt, items: allItems };
}

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000;

export async function getCatalog(
  scope: StoryVisibility,
  opts: {
    force?: boolean;
    ttlMs?: number;
    cache?: CatalogCacheAdapter;
    fetchCatalogDoc?: (s: StoryVisibility) => Promise<Catalog>;
    now?: () => number;
  } = {},
): Promise<Catalog> {
  const cache = opts.cache ?? dexieCatalogCache;
  const nowMs = (opts.now ?? Date.now)();
  const ttlMs = opts.ttlMs ?? DEFAULT_CACHE_TTL_MS;

  if (!opts.force) {
    try {
      const cached = await cache.get(scope);
      if (cached && nowMs - cached.cachedAt < ttlMs) {
        return { version: cached.version, updatedAt: cached.updatedAt, items: cached.items };
      }
    } catch {
      // Proceed to Firestore when IndexedDB is unavailable
    }
  }

  const fresh = await (opts.fetchCatalogDoc ?? fetchCatalogFromFirestore)(scope);
  try {
    await cache.put({
      scope,
      version: fresh.version,
      updatedAt: fresh.updatedAt,
      items: fresh.items,
      cachedAt: nowMs,
    });
  } catch {
    // Cache write failure is non-fatal
  }
  return fresh;
}

export async function listTags(): Promise<Tag[]> {
  const snap = await getDocs(collection(getFirestoreDb(), 'tags'));
  return snap.docs
    .map((d) => TagSchema.safeParse({ ...d.data(), id: d.id }))
    .filter((r) => r.success)
    .map((r) => r.data);
}
