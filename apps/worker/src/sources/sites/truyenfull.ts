import * as cheerio from 'cheerio';
import type { ChapterRef, SourceAdapter, StoryMeta } from '../adapter.js';
import { cleanChapterHtml } from '../clean.js';
import { politeFetch, type PoliteFetchOptions } from '../politeFetch.js';

export function truyenfullAdapter(fetchOpts: PoliteFetchOptions = {}): SourceAdapter {
  const site = 'truyenfull';
  return {
    site,
    domains: ['truyenfull.vn', 'truyenfull.io'],
    minDelayMs: 2500,
    async fetchStory(url: string): Promise<StoryMeta> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const title = $('h3.title, h1').first().text().trim() || 'Không rõ tên';
      const author = $('[itemprop="author"], .info a[href*="tac-gia"]').first().text().trim() || 'Khuyết danh';
      const sourceTags = $('[itemprop="genre"], .info a[href*="the-loai"]')
        .map((_, el) => $(el).text().trim())
        .get()
        .filter(Boolean);
      const statusText = $('.info .text-primary, .info .text-success').text().toLowerCase();
      const status = statusText.includes('hoàn') || statusText.includes('full') ? 'completed' : 'ongoing';
      const description = cleanChapterHtml($('.desc-text').html() ?? '', 'body');
      const coverUrl = $('.book img').attr('src') ?? undefined;
      return { title, author, description, coverUrl, sourceTags, status, language: 'vi' };
    },
    async listChapters(url: string): Promise<ChapterRef[]> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const refs: ChapterRef[] = [];
      $('ul.list-chapter li').each((idx, el) => {
        const a = $(el).find('a').first();
        const href = a.attr('href');
        if (!href) return;
        const absUrl = new URL(href, url).toString();
        const locked = $(el).hasClass('vip') || $(el).hasClass('locked') || $(el).attr('data-locked') === 'true';
        refs.push({
          no: idx + 1,
          title: a.text().trim() || `Chương ${idx + 1}`,
          url: absUrl,
          locked,
        });
      });
      return refs;
    },
    async fetchChapter(ref: ChapterRef): Promise<string> {
      const html = await politeFetch(site, ref.url, fetchOpts);
      return cleanChapterHtml(html, '#chapter-c, .chapter-c');
    },
  };
}
