import JSZip from 'jszip';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAdminDb } from '../data/firestore.js';
import type { DriveClient } from '../storage/drive.js';
import { createUploadHandlers, parseEpubBuffer } from './upload.js';

async function clearStoriesAndCatalog() {
  const db = getAdminDb();
  for (const col of ['stories', 'assets', 'catalog']) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) {
      if (col === 'stories') {
        const chaps = await d.ref.collection('chapters').get();
        for (const c of chaps.docs) await c.ref.delete();
      }
      await d.ref.delete();
    }
  }
}

async function buildEpubFixture(): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
  );
  zip.file(
    'OEBPS/content.opf',
    `<?xml version="1.0" encoding="utf-8"?>
    <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
      <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
        <dc:title>Truyện EPUB Test</dc:title>
        <dc:creator>Tác giả EPUB</dc:creator>
      </metadata>
      <manifest>
        <item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
        <item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
        <item id="c3" href="ch3.xhtml" media-type="application/xhtml+xml"/>
      </manifest>
      <spine>
        <itemref idref="c2"/>
        <itemref idref="c1"/>
        <itemref idref="c3"/>
      </spine>
    </package>`,
  );
  zip.file('OEBPS/ch1.xhtml', '<html><body><h1>Chương B</h1><p>Nội dung B</p></body></html>');
  zip.file('OEBPS/ch2.xhtml', '<html><body><h1>Chương A</h1><p>Nội dung A</p></body></html>');
  zip.file('OEBPS/ch3.xhtml', '<html><body><h1>Chương C</h1><p>Nội dung C</p></body></html>');
  return zip.generateAsync({ type: 'nodebuffer' });
}

function makeFakeDrive(files: Record<string, Buffer>): DriveClient {
  let seq = 0;
  return {
    uploadFile: vi.fn(async (_folderId, _name, body) => {
      seq += 1;
      return { fileId: `drive-file-${seq}`, bytes: body.byteLength, sha256: `sha-${seq}` };
    }),
    moveFile: vi.fn(),
    trashFile: vi.fn(),
    shareFolder: vi.fn(),
    unshareFolder: vi.fn(),
    listPermissions: vi.fn(async () => []),
    downloadFile: vi.fn(async (id) => {
      const b = files[id];
      if (!b) throw new Error(`Missing fake file ${id}`);
      return b;
    }),
    listFolderFiles: vi.fn(async () => []),
    storageQuota: vi.fn(async () => ({ limitBytes: 1000, usageBytes: 0 })),
    ensureFolders: vi.fn(),
  };
}

describe('worker inbox txt/epub upload_import (T1.6)', () => {
  beforeEach(async () => {
    await clearStoriesAndCatalog();
    await getAdminDb().doc('settings/app').set({
      schemaVersion: 1,
      clientAudioCacheMB: 500,
      driveFolders: {
        root: 'f-root',
        library: 'f-lib',
        private: 'f-priv',
        inbox: 'f-inbox',
        backups: 'f-bak',
      },
    });
  });

  afterAll(async () => {
    await clearStoriesAndCatalog();
  });

  it('parses epub chapters strictly in spine order', async () => {
    const epubBuf = await buildEpubFixture();
    const parsed = await parseEpubBuffer(epubBuf);
    expect(parsed.title).toBe('Truyện EPUB Test');
    expect(parsed.author).toBe('Tác giả EPUB');
    expect(parsed.chapters.map((c) => c.title)).toEqual(['Chương A', 'Chương B', 'Chương C']);
    expect(parsed.chapters[0]?.text).toContain('Nội dung A');
  });

  it('splits a 5 MB txt file into chapters, creates private story, and updates catalog/private only (AC-06.6)', async () => {
    const filler = 'Đây là một đoạn văn bản dài dùng để tạo file truyện mẫu khoảng năm megabyte. '.repeat(350);
    const parts: string[] = [];
    for (let i = 1; i <= 200; i++) {
      parts.push(`Chương ${i}: Tiêu đề chương ${i}\n${filler}`);
    }
    const bigTxt = Buffer.from(parts.join('\n\n'), 'utf8');
    expect(bigTxt.byteLength).toBeGreaterThan(4.5 * 1024 * 1024);

    const drive = makeFakeDrive({ 'inbox-txt-1': bigTxt });
    const handlers = createUploadHandlers(drive);
    const ctx = {
      log: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } as never,
      progress: vi.fn(async () => undefined),
      checkpoint: vi.fn(async () => undefined),
      isCancelled: vi.fn(async () => false),
      signal: new AbortController().signal,
    };

    const res = await handlers.upload_import(
      {
        id: 'upload-1',
        type: 'upload_import',
        payload: {
          inboxAssetId: 'inbox-txt-1',
          format: 'txt',
          title: 'Truyện TXT 5MB',
          author: 'Tác giả Test',
        },
        status: 'running',
        priority: 1,
        attempts: 0,
        maxAttempts: 1,
        runAfter: '2026-11-27T00:00:00.000Z',
        createdBy: 'owner-uid',
        createdAt: '2026-11-27T00:00:00.000Z',
      },
      ctx,
    );

    expect(res.status).toBe('done');
    const storyId = (res as { status: 'done'; result: { storyId: string; chapterCount: number } }).result.storyId;
    const db = getAdminDb();
    const storySnap = await db.doc(`stories/${storyId}`).get();
    expect(storySnap.data()?.visibility).toBe('private');
    expect(storySnap.data()?.chapterCount).toBe(200);

    const ch12 = await db.doc(`stories/${storyId}/chapters/0012`).get();
    expect(ch12.data()?.title).toBe('Chương 12: Tiêu đề chương 12');

    const privCat = await db.doc('catalog/private').get();
    const sharedCat = await db.doc('catalog/shared').get();
    expect((privCat.data()?.items as { id: string }[]).map((i) => i.id)).toContain(storyId);
    expect((sharedCat.data()?.items as { id: string }[]).map((i) => i.id)).not.toContain(storyId);
  });
});
