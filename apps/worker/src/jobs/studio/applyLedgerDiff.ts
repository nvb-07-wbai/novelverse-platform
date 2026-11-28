import { LedgerSchema, type JsonPatchOp, type Ledger } from '@novelverse/shared';
import { getAdminDb } from '../../data/firestore.js';

const ALLOWED_PATH_RE = /^\/(characters|world)(\/[^/]+)*$/;
const UNSAFE_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export class LedgerVersionConflictError extends Error {
  constructor(expected: number, actual: number) {
    super(`Ledger version conflict: expected ${expected}, found ${actual}`);
    this.name = 'LedgerVersionConflictError';
  }
}

export function validateLedgerOpPath(path: string): string[] {
  if (!ALLOWED_PATH_RE.test(path)) {
    throw new Error(`Invalid ledger patch path "${path}": must target /characters or /world`);
  }
  const segments = path.slice(1).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
  if (segments.some((s) => !s || UNSAFE_SEGMENTS.has(s))) {
    throw new Error(`Unsafe ledger patch path "${path}"`);
  }
  return segments;
}

export function applyLedgerPatchInMemory(ledger: Ledger, ops: JsonPatchOp[], chapterNo: number): Ledger {
  const root: { characters: Record<string, unknown>; world: Record<string, unknown> } = {
    characters: structuredClone(ledger.characters),
    world: structuredClone(ledger.world),
  };

  for (const op of ops) {
    const segments = validateLedgerOpPath(op.path);
    if (segments.length < 2) {
      if (op.op === 'remove') throw new Error(`Cannot remove top-level ledger key "${op.path}"`);
      if (typeof op.value !== 'object' || op.value === null || Array.isArray(op.value)) {
        throw new Error(`Top-level ledger value for "${op.path}" must be an object`);
      }
      root[segments[0] as 'characters' | 'world'] = structuredClone(op.value) as Record<string, unknown>;
      continue;
    }

    let cursor: Record<string, unknown> = root[segments[0] as 'characters' | 'world'];
    for (let i = 1; i < segments.length - 1; i += 1) {
      const seg = segments[i]!;
      const existing = cursor[seg];
      if (typeof existing !== 'object' || existing === null || Array.isArray(existing)) {
        if (op.op === 'remove') break;
        cursor[seg] = {};
      }
      cursor = cursor[seg] as Record<string, unknown>;
    }

    const leaf = segments.at(-1)!;
    if (op.op === 'remove') {
      delete cursor[leaf];
    } else {
      cursor[leaf] = structuredClone(op.value);
    }
  }

  return LedgerSchema.parse({
    ...ledger,
    characters: root.characters,
    world: root.world,
    version: ledger.version + 1,
    lastChapterNo: Math.max(ledger.lastChapterNo, chapterNo),
    stale: false,
    updatedAt: new Date().toISOString(),
  });
}

export async function commitLedgerDiff(
  projectId: string,
  chapterNo: number,
  ops: JsonPatchOp[],
  expectedVersion?: number,
): Promise<Ledger> {
  const db = getAdminDb();
  const ledgerRef = db.doc(`studioProjects/${projectId}/ledgers/current`);
  const diffRef = db.doc(`studioProjects/${projectId}/ledgerDiffs/${String(chapterNo).padStart(4, '0')}`);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ledgerRef);
    const current = snap.exists
      ? LedgerSchema.parse({ ...snap.data(), id: 'current' })
      : LedgerSchema.parse({
          id: 'current',
          stale: false,
          version: 0,
          lastChapterNo: 0,
          characters: {},
          world: {},
          updatedAt: new Date().toISOString(),
        });

    if (expectedVersion !== undefined && current.version !== expectedVersion) {
      throw new LedgerVersionConflictError(expectedVersion, current.version);
    }

    const next = applyLedgerPatchInMemory(current, ops, chapterNo);
    tx.set(ledgerRef, next);
    tx.set(diffRef, {
      id: String(chapterNo).padStart(4, '0'),
      chapterNo,
      ops,
      applied: true,
      createdAt: new Date().toISOString(),
    });
    return next;
  });
}
