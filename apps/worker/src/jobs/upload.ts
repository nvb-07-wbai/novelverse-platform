import path from 'node:path';
import * as cheerio from 'cheerio';
import JSZip from 'jszip';
import { splitTxtChapters } from '@novelverse/shared';
import { createStoryWithChapters, getDriveFolders } from '../data/stories.js';
import { JobError, registerHandler, type Handler } from '../runner/handlers.js';
import { cleanChapterHtml } from '../sources/clean.js';
import type { DriveClient } from '../storage/drive.js';

export interface ParsedEpub {
  title: string;
  author: string;
  chapters: { title: string; text: string }[];
}

export async function parseEpubBuffer(buf: Buffer): Promise<ParsedEpub> {
  const zip = await JSZip.loadAsync(buf);
  const containerXml = await zip.file('META-INF/container.xml')?.async('string');
  if (!containerXml) throw new Error('Invalid EPUB: missing META-INF/container.xml');

  const $c = cheerio.load(containerXml, { xmlMode: true });
  const opfPath = $c('rootfile').attr('full-path');
  if (!opfPath) throw new Error('Invalid EPUB: missing OPF rootfile');

  const opfXml = await zip.file(opfPath)?.async('string');
  if (!opfXml) throw new Error(`Invalid EPUB: missing ${opfPath}`);

  const $o = cheerio.load(opfXml, { xmlMode: true });
  const title = $o('metadata dc\\:title, metadata title').first().text().trim() || 'Truyện EPUB';
  const author = $o('metadata dc\\:creator, metadata creator').first().text().trim() || 'Khuyết danh';

  const manifest = new Map<string, string>();
  $o('manifest item').each((_, el) => {
    const id = $o(el).attr('id');
    const href = $o(el).attr('href');
    if (id && href) manifest.set(id, href);
  });

  const opfDir = path.posix.dirname(opfPath);
  const chapters: { title: string; text: string }[] = [];

  const refs = $o('spine itemref').toArray();
  for (let i = 0; i < refs.length; i += 1) {
    const idref = $o(refs[i]).attr('idref');
    const href = idref ? manifest.get(idref) : undefined;
    if (!href) continue;
    const resolved = opfDir === '.' ? href : path.posix.join(opfDir, decodeURIComponent(href));
    const html = await zip.file(resolved)?.async('string');
    if (!html) continue;

    const $h = cheerio.load(html);
    const heading =
      $h('h1, h2, title').first().text().trim() || `Chương ${chapters.length + 1}`;
    const bodyText = cleanChapterHtml(html, 'body');
    if (bodyText) {
      chapters.push({ title: heading, text: bodyText });
    }
  }
  return { title, author, chapters };
}

export function createUploadHandlers(drive: DriveClient) {
  const list_inbox: Handler<'list_inbox'> = async (_job, ctx) => {
    const folders = await getDriveFolders();
    const all = await drive.listFolderFiles(folders.inbox);
    const files = all.filter((f) => /\.(txt|epub)$/i.test(f.name));
    ctx.log.info({ count: files.length }, 'Listed inbox files');
    return { status: 'done', result: { files } };
  };

  const upload_import: Handler<'upload_import'> = async (job, ctx) => {
    const raw = await drive.downloadFile(job.payload.inboxAssetId);
    let title = job.payload.title?.trim() || 'Truyện mới';
    let author = job.payload.author?.trim() || 'Khuyết danh';
    let chapters: { title: string; text: string }[];

    if (job.payload.format === 'epub') {
      const parsed = await parseEpubBuffer(raw);
      title = job.payload.title?.trim() || parsed.title;
      author = job.payload.author?.trim() || parsed.author;
      chapters = parsed.chapters;
    } else {
      const pattern = job.payload.chapterPattern
        ? new RegExp(job.payload.chapterPattern, 'i')
        : undefined;
      chapters = splitTxtChapters(raw.toString('utf8'), pattern);
      if (chapters.length === 0) {
        chapters = [{ title: 'Chương 1', text: raw.toString('utf8') }];
      }
    }

    if (chapters.length === 0) {
      throw new JobError('INVALID_PAYLOAD', 'Không tách được chương nào từ file.');
    }

    const storyId = await createStoryWithChapters(
      drive,
      { title, author, origin: 'uploaded' },
      chapters,
      (done, total) => ctx.progress(done, total),
    );

    ctx.log.info({ storyId, chapterCount: chapters.length }, 'Imported story from inbox');
    return { status: 'done', result: { storyId, chapterCount: chapters.length } };
  };

  return { list_inbox, upload_import };
}

export function registerUploadHandlers(drive: DriveClient): void {
  const handlers = createUploadHandlers(drive);
  registerHandler('list_inbox', handlers.list_inbox);
  registerHandler('upload_import', handlers.upload_import);
}
