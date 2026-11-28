import type { Firestore } from 'firebase-admin/firestore';
import { getAdminDb } from './firestore.js';

export interface SerializedDocument {
  path: string;
  data: FirebaseFirestore.DocumentData;
}

export async function collectAllDocuments(db: Firestore = getAdminDb()): Promise<string[]> {
  const lines: string[] = [];

  async function walkCollection(colRef: FirebaseFirestore.CollectionReference) {
    const snap = await colRef.get();
    for (const docSnap of snap.docs) {
      lines.push(JSON.stringify({ path: docSnap.ref.path, data: docSnap.data() }));
      const subCols = await docSnap.ref.listCollections();
      for (const sub of subCols) {
        await walkCollection(sub);
      }
    }
  }

  for (const col of await db.listCollections()) {
    await walkCollection(col);
  }
  return lines;
}

export async function restoreSerializedDocuments(
  lines: string[],
  db: Firestore = getAdminDb(),
): Promise<number> {
  let restoredDocs = 0;
  for (let i = 0; i < lines.length; i += 400) {
    const chunk = lines.slice(i, i + 400);
    const batch = db.batch();
    for (const line of chunk) {
      const parsed = JSON.parse(line) as SerializedDocument;
      batch.set(db.doc(parsed.path), parsed.data);
      restoredDocs += 1;
    }
    await batch.commit();
  }
  return restoredDocs;
}
