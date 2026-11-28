import * as cheerio from 'cheerio';
import type { ChapterRef, SourceAdapter, StoryMeta } from '../adapter.js';
import { cleanChapterHtml } from '../clean.js';
import { politeFetch, type PoliteFetchOptions } from '../politeFetch.js';

export function tangthuvienAdapter(fetchOpts: PoliteFetchOptions = {}): SourceAdapter {
  const site = 'tangthuvien';
  return {
    site,
    domains: ['truyen.tangthuvien.vn', 'tangthuvien.vn'],
    minDelayMs: 2500,
    async fetchStory(url: string): Promise<StoryMeta> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const title = $('.book-info h1, h1').first().text().trim() || 'Không rõ tên';
      const author = $('.book-info .author, a[href*="tac-gia"]').first().text().trim() || 'Khuyết danh';
      const sourceTags = $('.book-info .tag a')
        .map((_, el) => $(el).text().trim())
        .get()
        .filter(Boolean);
      const statusText = $('.book-info .status').text().toLowerCase();
      const status = statusText.includes('hoàn') ? 'completed' : 'ongoing';
      const description = cleanChapterHtml($('.book-intro').html() ?? '', 'body');
      const coverUrl = $('.book-img img').attr('src') ?? undefined;
      return { title, author, description, coverUrl, sourceTags, status, language: 'vi' };
    },
    async listChapters(url: string): Promise<ChapterRef[]> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const refs: ChapterRef[] = [];
      $('ul.cf li, .chapter-list li').each((idx, el) => {
        const a = $(el).find('a').first();
        const href = a.attr('href');
        if (!href) return;
        const locked = $(el).hasClass('vip') || $(el).attr('data-locked') === 'true';
        refs.push({
          no: idx + 1,
          title: a.text().trim() || `Chương ${idx + 1}`,
          url: new URL(href, url).toString(),
          locked,
        });
      });
      return refs;
    },
    async fetchChapter(ref: ChapterRef): Promise<string> {
      const html = await politeFetch(site, ref.url, fetchOpts);
      return cleanChapterHtml(html, '.box-chap, .chapter-content');
    },
  };
}
