import console from 'node:console';
import process from 'node:process';
import { buildCatalog, type Story } from '@novelverse/shared';
import { getAdminDb } from '../apps/worker/src/data/firestore.js';

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('Refusing to seed without FIRESTORE_EMULATOR_HOST set.');
  }
  const db = getAdminDb();
  const now = new Date().toISOString();

  await db.doc('members/owner@example.com').set({
    email: 'owner@example.com',
    role: 'owner',
    status: 'active',
    driveShared: true,
    invitedAt: now,
  });
  await db.doc('members/reader@example.com').set({
    email: 'reader@example.com',
    role: 'reader',
    status: 'active',
    driveShared: true,
    invitedAt: now,
  });

  await db.doc('tags/tien-hiep').set({ id: 'tien-hiep', name: 'Tiên Hiệp', group: 'genre' });
  await db.doc('tags/huyen-huyen').set({ id: 'huyen-huyen', name: 'Huyền Huyễn', group: 'genre' });

  const seedStories: Story[] = [
    {
      id: 'seed-story-1',
      title: '[SEED] Phàm Nhân Lộ',
      author: 'Mẫu Dữ Liệu',
      description: 'Dữ liệu seed cho Firebase Emulator.',
      status: 'ongoing',
      origin: 'uploaded',
      visibility: 'shared',
      language: 'vi',
      sourceLanguage: 'vi',
      sources: [],
      tags: [{ id: 'tien-hiep', aiSuggested: false, approved: true }],
      chapterCount: 2,
      audioReadyCount: 0,
      createdAt: now,
      updatedAt: now,
    },
  ];

  for (const s of seedStories) {
    await db.doc(`stories/${s.id}`).set(s);
  }
  await db.doc('catalog/shared').set(buildCatalog(seedStories, 'shared', 1, now)[0]!);
  await db.doc('catalog/private').set(buildCatalog(seedStories, 'private', 1, now)[0]!);

  console.log('Seeded Firestore Emulator cleanly.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
