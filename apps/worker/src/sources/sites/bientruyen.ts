import * as cheerio from 'cheerio';
import type { ChapterRef, SourceAdapter, StoryMeta } from '../adapter.js';
import { cleanChapterHtml } from '../clean.js';
import { politeFetch, SourceError, type PoliteFetchOptions } from '../politeFetch.js';

const BIENTRUYEN_VIP_PAYWALL_RE = /(?:chương\s+vip|vui lòng đăng nhập để đọc|nâng cấp.*vip|mở khóa chương)/i;

function parseBientruyenChapterNo(url: string): number {
  const m = url.match(/\/chuong\/(\d+)/i);
  return m?.[1] ? Number(m[1]) : 0;
}

export function bientruyenAdapter(fetchOpts: PoliteFetchOptions = {}): SourceAdapter {
  const site = 'bientruyen';
  return {
    site,
    domains: ['bientruyen.com'],
    minDelayMs: 2500,
    async fetchStory(url: string): Promise<StoryMeta> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const rawTitle = $('h1').first().text().trim() || 'Không rõ tên';

      let author =
        $('a[href*="/tac-gia/"]').first().text().trim() ||
        $('[itemprop="author"]').first().text().trim() ||
        '';
      let title = rawTitle;
      if (!author && rawTitle.includes(' - ')) {
        const idx = rawTitle.lastIndexOf(' - ');
        title = rawTitle.slice(0, idx).trim() || rawTitle;
        author = rawTitle.slice(idx + 3).trim();
      }
      if (!author) author = 'Khuyết danh';

      const sourceTags = $('a[href*="/the-loai/"]')
        .map((_, el) => $(el).text().trim())
        .get()
        .filter(Boolean);

      const statusText = $('span').text().toLowerCase();
      const status = statusText.includes('hoàn thành') ? 'completed' : 'ongoing';

      const metaDesc = $('meta[name="description"]').attr('content')?.trim() ?? '';
      const introCandidate = $('p')
        .map((_, el) => $(el).text().trim())
        .get()
        .find((t) => t.length > 60 && !t.includes('Bản ghi âm sách nói') && !t.includes('Nghiêm cấm'));
      const description = cleanChapterHtml(introCandidate || metaDesc, 'body');
      const rawCover = $('meta[property="og:image"]').attr('content') ?? undefined;
      const coverUrl = rawCover ? new URL(rawCover, url).toString() : undefined;

      return {
        title,
        author,
        description,
        coverUrl,
        sourceTags: [...new Set(sourceTags)],
        status,
        language: 'vi',
      };
    },
    async listChapters(url: string): Promise<ChapterRef[]> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const byUrl = new Map<string, ChapterRef>();

      $('a[href*="/chuong/"]').each((_, el) => {
        const $el = $(el);
        const href = $el.attr('href');
        if (!href) return;
        const absUrl = new URL(href, url).toString();
        const no = parseBientruyenChapterNo(absUrl);
        if (!no || byUrl.has(absUrl)) return;

        const labelText = $el.find('span.line-clamp-1').first().text().trim() || $el.text().trim();
        const locked =
          $el.closest('[data-locked="true"], .vip, .locked').length > 0 ||
          /\bvip\b/i.test(labelText);

        byUrl.set(absUrl, {
          no,
          title: labelText || `Chương ${no}`,
          url: absUrl,
          locked,
        });
      });

      return [...byUrl.values()].sort((a, b) => a.no - b.no);
    },
    async fetchChapter(ref: ChapterRef): Promise<string> {
      const html = await politeFetch(site, ref.url, fetchOpts);
      const $ = cheerio.load(html);
      const rootText = $('article#reader-root').text().trim();
      const contentEl = $('.chapter-content').first();
      if (contentEl.length === 0) {
        if (BIENTRUYEN_VIP_PAYWALL_RE.test(rootText) || BIENTRUYEN_VIP_PAYWALL_RE.test(html)) {
          throw new SourceError('SOURCE_BLOCKED', `Bientruyen chapter is VIP/locked: ${ref.url}`);
        }
        throw new SourceError('SOURCE_CHANGED', `Missing .chapter-content at ${ref.url}`);
      }
      const text = cleanChapterHtml(contentEl.html() ?? '', 'body');
      if (!text || (BIENTRUYEN_VIP_PAYWALL_RE.test(text) && text.length < 400)) {
        if (BIENTRUYEN_VIP_PAYWALL_RE.test(rootText) || BIENTRUYEN_VIP_PAYWALL_RE.test(html)) {
          throw new SourceError('SOURCE_BLOCKED', `Bientruyen chapter is VIP/locked: ${ref.url}`);
        }
        throw new SourceError('SOURCE_CHANGED', `Empty chapter body at ${ref.url}`);
      }
      return text;
    },
  };
}
