import { assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, query, runTransaction, setDoc, updateDoc, where } from 'firebase/firestore';
import { afterAll, beforeEach, describe, it } from 'vitest';
import { asOwner, asReader, asStranger, closeTestEnv, getTestEnv, resetDb, seedDoc } from './helpers.js';

const OWNER_EMAIL = 'owner@example.com';
const READER_EMAIL = 'reader@example.com';
const REVOKED_EMAIL = 'revoked@example.com';

async function seedBaseMembers() {
  await seedDoc(`members/${OWNER_EMAIL}`, {
    email: OWNER_EMAIL,
    role: 'owner',
    status: 'active',
    driveShared: true,
  });
  await seedDoc(`members/${READER_EMAIL}`, {
    email: READER_EMAIL,
    role: 'reader',
    status: 'active',
    driveShared: true,
  });
  await seedDoc(`members/${REVOKED_EMAIL}`, {
    email: REVOKED_EMAIL,
    role: 'reader',
    status: 'revoked',
    driveShared: false,
  });
}

describe('Firestore security rules — identity & library (T1.2)', () => {
  beforeEach(async () => {
    await resetDb();
    await seedBaseMembers();
  });

  afterAll(async () => {
    await closeTestEnv();
  });

  it('denies strangers and non-members by default (AC-01.1)', async () => {
    await seedDoc('stories/s1', { visibility: 'shared', title: 'Shared' });
    await seedDoc('catalog/shared', { version: 1, items: [] });

    const stranger = await asStranger();
    await assertFails(getDoc(doc(stranger, 'stories/s1')));
    await assertFails(getDoc(doc(stranger, 'catalog/shared')));

    const outsider = (await getTestEnv())
      .authenticatedContext('outsider-uid', { email: 'outsider@example.com', email_verified: true })
      .firestore();
    await assertFails(getDoc(doc(outsider, 'catalog/shared')));
    await assertFails(getDoc(doc(outsider, 'stories/s1')));
  });

  it('denies revoked members and unverified emails', async () => {
    await seedDoc('catalog/shared', { version: 1, items: [] });
    const revoked = await asReader(REVOKED_EMAIL, 'revoked-uid');
    await assertFails(getDoc(doc(revoked, 'catalog/shared')));

    const unverified = (await getTestEnv())
      .authenticatedContext('reader-uid', { email: READER_EMAIL, email_verified: false })
      .firestore();
    await assertFails(getDoc(doc(unverified, 'catalog/shared')));
  });

  it('allows reader to read own member doc only, and forbids changing role (AC-01.4)', async () => {
    const reader = await asReader(READER_EMAIL, 'reader-uid');
    await assertSucceeds(getDoc(doc(reader, `members/${READER_EMAIL}`)));
    await assertFails(getDoc(doc(reader, `members/${OWNER_EMAIL}`)));
    await assertFails(updateDoc(doc(reader, `members/${READER_EMAIL}`), { role: 'owner' }));

    const owner = await asOwner(OWNER_EMAIL, 'owner-uid');
    await assertSucceeds(
      setDoc(doc(owner, 'members/friend@example.com'), {
        email: 'friend@example.com',
        role: 'reader',
        status: 'active',
        driveShared: false,
      }),
    );
  });

  it('isolates profiles, shelf, and progress per uid', async () => {
    await seedDoc('profiles/reader-uid', { uid: 'reader-uid', email: READER_EMAIL });
    await seedDoc('profiles/other-uid', { uid: 'other-uid', email: 'other@example.com' });
    await seedDoc('progress/other-uid_s1', { uid: 'other-uid', storyId: 's1', chapterNo: 1 });

    const reader = await asReader(READER_EMAIL, 'reader-uid');
    await assertSucceeds(getDoc(doc(reader, 'profiles/reader-uid')));
    await assertSucceeds(setDoc(doc(reader, 'profiles/reader-uid'), { lastSeenAt: '2026-11-28T00:00:00Z' }, { merge: true }));
    await assertFails(setDoc(doc(reader, 'profiles/reader-uid'), { email: OWNER_EMAIL }, { merge: true }));
    await assertFails(setDoc(doc(reader, 'profiles/reader-uid'), { uid: 'owner-uid' }, { merge: true }));
    await assertSucceeds(setDoc(doc(reader, 'profiles/reader-uid/shelf/s1'), { status: 'reading' }));
    await assertSucceeds(setDoc(doc(reader, 'progress/reader-uid_s1'), { uid: 'reader-uid', chapterNo: 2 }));

    await assertFails(getDoc(doc(reader, 'profiles/other-uid')));
    await assertFails(getDoc(doc(reader, 'progress/other-uid_s1')));
    await assertFails(setDoc(doc(reader, 'progress/other-uid_s1'), { uid: 'other-uid', chapterNo: 9 }));
    await assertFails(setDoc(doc(reader, 'progress/reader-uid_s_forged'), { uid: 'other-uid', chapterNo: 1 }));

    // M-2: deleteMyData runs where('uid', '==', uid) on progress
    await setDoc(doc(reader, 'progress/reader-uid_s2'), { uid: 'reader-uid', chapterNo: 1 });
    const progSnap = await assertSucceeds(
      getDocs(query(collection(reader, 'progress'), where('uid', '==', 'reader-uid'))),
    );
    for (const d of progSnap.docs) {
      await assertSucceeds(deleteDoc(d.ref));
    }
  });

  it('enforces shared vs private visibility on catalog, stories, chapters, glossary, and assets', async () => {
    await seedDoc('catalog/shared', { version: 1, items: [] });
    await seedDoc('catalog/private', { version: 1, items: [] });
    await seedDoc('tags/tien-hiep', { name: 'Tiên Hiệp' });
    await seedDoc('stories/shared-1', { visibility: 'shared', title: 'Shared' });
    await seedDoc('stories/shared-1/chapters/0001', { no: 1, title: 'Ch1' });
    await seedDoc('stories/shared-1/glossary/g1', { source: 'A', target: 'B' });
    await seedDoc('stories/priv-1', { visibility: 'private', title: 'Private' });
    await seedDoc('stories/priv-1/chapters/0001', { no: 1, title: 'Secret' });
    await seedDoc('assets/a-lib', { folder: 'library', driveFileId: 'd1' });
    await seedDoc('assets/a-priv', { folder: 'private', driveFileId: 'd2' });
    await seedDoc('audioAssets/k1', { audioKey: 'k1', assetId: 'a-lib' });
    await seedDoc('settings/tts', { prefetchReader: 10, bundleSize: 4 });
    await seedDoc('aiUsageDaily/2026-11-27', { totalTokens: 100 });

    const reader = await asReader(READER_EMAIL, 'reader-uid');
    await assertSucceeds(getDoc(doc(reader, 'catalog/shared')));
    await assertSucceeds(getDoc(doc(reader, 'tags/tien-hiep')));
    await assertSucceeds(getDoc(doc(reader, 'stories/shared-1')));
    await assertSucceeds(getDoc(doc(reader, 'stories/shared-1/chapters/0001')));
    await assertSucceeds(getDoc(doc(reader, 'assets/a-lib')));
    await assertSucceeds(getDoc(doc(reader, 'audioAssets/k1')));
    await assertSucceeds(getDoc(doc(reader, 'settings/tts')));

    await assertFails(getDoc(doc(reader, 'catalog/private')));
    await assertFails(getDoc(doc(reader, 'stories/priv-1')));
    await assertFails(getDoc(doc(reader, 'stories/priv-1/chapters/0001')));
    await assertFails(getDoc(doc(reader, 'stories/shared-1/glossary/g1')));
    await assertFails(getDoc(doc(reader, 'assets/a-priv')));
    await assertFails(getDoc(doc(reader, 'aiUsageDaily/2026-11-27')));
    await assertFails(setDoc(doc(reader, 'stories/shared-1'), { visibility: 'private' }));
    await assertFails(setDoc(doc(reader, 'settings/tts'), { bundleSize: 99 }));

    const owner = await asOwner(OWNER_EMAIL, 'owner-uid');
    await assertSucceeds(getDoc(doc(owner, 'catalog/private')));
    await assertSucceeds(getDoc(doc(owner, 'stories/priv-1/chapters/0001')));
    await assertSucceeds(getDoc(doc(owner, 'stories/shared-1/glossary/g1')));
    await assertSucceeds(getDoc(doc(owner, 'assets/a-priv')));
    await assertSucceeds(getDoc(doc(owner, 'aiUsageDaily/2026-11-27')));
    await assertSucceeds(setDoc(doc(owner, 'stories/priv-1'), { visibility: 'private', title: 'Updated' }));
    // Owner cannot write directly to audit/telemetry collections from client
    await assertFails(setDoc(doc(owner, 'aiUsageDaily/2026-11-27'), { totalTokens: 0 }));
  });

  it('enforces jobs creation, read isolation, and owner-only updates (T1.4)', async () => {
    await seedDoc('settings/tts', { voiceProfileId: 'vp1', prefetchReader: 10, bundleSize: 4 });
    await seedDoc('stories/shared-1', { visibility: 'shared', title: 'Shared' });
    await seedDoc('stories/priv-1', { visibility: 'private', title: 'Private' });
    await seedDoc('jobs/owner-job-1', {
      type: 'import',
      status: 'queued',
      createdBy: 'owner-uid',
    });

    const reader = await asReader(READER_EMAIL, 'reader-uid');
    const validTtsId = 'tts:shared-1:3:vp1';
    await assertSucceeds(
      setDoc(doc(reader, `jobs/${validTtsId}`), {
        type: 'tts',
        payload: { storyId: 'shared-1', chapterNo: 3 },
        status: 'queued',
        priority: 2,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'reader-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      }),
    );
    await assertSucceeds(getDoc(doc(reader, `jobs/${validTtsId}`)));

    // M-1: Reader checking/transacting a non-existent deterministic TTS job succeeds
    const nonExistentRef = doc(reader, 'jobs/tts:shared-1:9:vp1');
    await assertSucceeds(getDoc(nonExistentRef));
    await assertSucceeds(
      runTransaction(reader, async (tx) => {
        const snap = await tx.get(nonExistentRef);
        if (!snap.exists()) {
          tx.set(nonExistentRef, {
            type: 'tts',
            payload: { storyId: 'shared-1', chapterNo: 9 },
            status: 'queued',
            priority: 2,
            attempts: 0,
            maxAttempts: 3,
            runAfter: '2026-11-27T00:00:00.000Z',
            createdBy: 'reader-uid',
            createdAt: '2026-11-27T00:00:00.000Z',
          });
        }
      }),
    );

    // Wrong deterministic ID rejected
    await assertFails(
      setDoc(doc(reader, 'jobs/tts:shared-1:3:wrong'), {
        type: 'tts',
        payload: { storyId: 'shared-1', chapterNo: 3 },
        status: 'queued',
        priority: 2,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'reader-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      }),
    );

    // Non-tts job by reader rejected
    await assertFails(
      setDoc(doc(reader, 'jobs/import-1'), {
        type: 'import',
        payload: { url: 'https://example.com' },
        status: 'queued',
        priority: 0,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'reader-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      }),
    );

    // Reader cannot read other user's job
    await assertFails(getDoc(doc(reader, 'jobs/owner-job-1')));

    // Owner can update allowed status/attempts/runAfter fields
    const owner = await asOwner(OWNER_EMAIL, 'owner-uid');
    await assertSucceeds(updateDoc(doc(owner, 'jobs/owner-job-1'), { status: 'cancelled' }));
    await assertFails(updateDoc(doc(owner, 'jobs/owner-job-1'), { type: 'tts' }));

    // F-1: Owner can requeue done / failed / cancelled fixed-ID jobs via update of allowed keys,
    // while full document overwrite (setDoc) remains denied and Reader cannot requeue.
    await seedDoc('jobs/share_library:reader@example.com', {
      type: 'share_library',
      payload: { email: 'reader@example.com' },
      status: 'done',
      priority: 5,
      attempts: 1,
      maxAttempts: 3,
      runAfter: '2026-11-27T00:00:00.000Z',
      createdBy: 'owner-uid',
      createdAt: '2026-11-27T00:00:00.000Z',
      finishedAt: '2026-11-27T01:00:00.000Z',
      result: { shared: true },
    });
    await seedDoc('jobs/studio_write_arc:p1:arc-01', {
      type: 'studio_write_arc',
      payload: { projectId: 'p1', arcId: 'arc-01' },
      status: 'failed',
      priority: 5,
      attempts: 3,
      maxAttempts: 3,
      runAfter: '2026-11-27T00:00:00.000Z',
      createdBy: 'owner-uid',
      createdAt: '2026-11-27T00:00:00.000Z',
      finishedAt: '2026-11-27T01:00:00.000Z',
      error: { code: 'TRANSIENT', message: 'Network failed' },
    });
    await seedDoc('jobs/tts:shared-1:4:vp1', {
      type: 'tts',
      payload: { storyId: 'shared-1', chapterNo: 4 },
      status: 'cancelled',
      priority: 5,
      attempts: 1,
      maxAttempts: 3,
      runAfter: '2026-11-27T00:00:00.000Z',
      createdBy: 'owner-uid',
      createdAt: '2026-11-27T00:00:00.000Z',
    });

    const requeuePatch = (payload: Record<string, unknown>) => ({
      status: 'queued',
      payload,
      attempts: 0,
      runAfter: '2026-11-28T00:00:00.000Z',
    });
    await assertSucceeds(
      updateDoc(doc(owner, 'jobs/share_library:reader@example.com'), requeuePatch({ email: 'reader@example.com' })),
    );
    await assertSucceeds(
      updateDoc(doc(owner, 'jobs/studio_write_arc:p1:arc-01'), requeuePatch({ projectId: 'p1', arcId: 'arc-01' })),
    );
    await assertSucceeds(
      updateDoc(doc(owner, 'jobs/tts:shared-1:4:vp1'), requeuePatch({ storyId: 'shared-1', chapterNo: 4 })),
    );

    // Full setDoc overwrite on existing fixed-ID job remains denied (changes createdAt / drops worker fields)
    await assertFails(
      setDoc(doc(owner, 'jobs/share_library:reader@example.com'), {
        type: 'share_library',
        payload: { email: 'reader@example.com' },
        status: 'queued',
        priority: 5,
        attempts: 0,
        maxAttempts: 3,
        runAfter: '2026-11-28T00:00:00.000Z',
        createdBy: 'owner-uid',
        createdAt: '2026-11-28T00:00:00.000Z',
      }),
    );

    // Reader cannot requeue own finished/active job or Owner job
    await seedDoc('jobs/tts:shared-1:5:vp1', {
      type: 'tts',
      payload: { storyId: 'shared-1', chapterNo: 5 },
      status: 'failed',
      priority: 5,
      attempts: 3,
      maxAttempts: 3,
      runAfter: '2026-11-27T00:00:00.000Z',
      createdBy: 'reader-uid',
      createdAt: '2026-11-27T00:00:00.000Z',
    });
    await assertFails(
      updateDoc(doc(reader, 'jobs/tts:shared-1:5:vp1'), requeuePatch({ storyId: 'shared-1', chapterNo: 5 })),
    );
    await assertFails(
      updateDoc(doc(reader, 'jobs/studio_write_arc:p1:arc-01'), requeuePatch({ projectId: 'p1', arcId: 'arc-01' })),
    );
  });

  it('restricts studioProjects and skills strictly to owner (AC-09.1)', async () => {
    await seedDoc('studioProjects/p1', { id: 'p1', title: 'Draft Novel' });
    await seedDoc('studioProjects/p1/bible/e1', { id: 'e1', title: 'Hard Rule' });
    await seedDoc('skills/sk1', { id: 'sk1', name: 'Style', content: 'Keep pacing tight' });

    const reader = await asReader(READER_EMAIL, 'reader-uid');
    await assertFails(getDoc(doc(reader, 'studioProjects/p1')));
    await assertFails(getDoc(doc(reader, 'studioProjects/p1/bible/e1')));
    await assertFails(setDoc(doc(reader, 'studioProjects/p2'), { id: 'p2', title: 'X' }));
    await assertFails(getDoc(doc(reader, 'skills/sk1')));
    await assertFails(setDoc(doc(reader, 'skills/sk2'), { name: 'Hack' }));

    const owner = await asOwner(OWNER_EMAIL, 'owner-uid');
    await assertSucceeds(getDoc(doc(owner, 'studioProjects/p1')));
    await assertSucceeds(getDoc(doc(owner, 'studioProjects/p1/bible/e1')));
    await assertSucceeds(setDoc(doc(owner, 'studioProjects/p1/arcs/a1'), { id: 'a1', title: 'Arc 1' }));
    await assertSucceeds(getDoc(doc(owner, 'skills/sk1')));
    await assertSucceeds(setDoc(doc(owner, 'skills/sk2'), { name: 'Voice' }));
  });
});
