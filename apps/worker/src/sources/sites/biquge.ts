import * as cheerio from 'cheerio';
import type { ChapterRef, SourceAdapter, StoryMeta } from '../adapter.js';
import { cleanChapterHtml } from '../clean.js';
import { politeFetch, type PoliteFetchOptions } from '../politeFetch.js';

export function biqugeAdapter(fetchOpts: PoliteFetchOptions = {}): SourceAdapter {
  const site = 'biquge';
  return {
    site,
    domains: ['biquge.com', 'xbiquge.la', '69shuba.com'],
    minDelayMs: 2500,
    async fetchStory(url: string): Promise<StoryMeta> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const title = $('#info h1, h1').first().text().trim() || '未知书名';
      const authorRaw = $('#info p').first().text().trim();
      const author = authorRaw.replace(/^作\s*者[：:]\s*/, '').trim() || '佚名';
      const description = cleanChapterHtml($('#intro').html() ?? '', 'body');
      const coverUrl = $('#fmimg img').attr('src') ?? undefined;
      return { title, author, description, coverUrl, sourceTags: [], status: 'ongoing', language: 'zh' };
    },
    async listChapters(url: string): Promise<ChapterRef[]> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const refs: ChapterRef[] = [];
      $('#list dd a, #catalog ul li a').each((idx, el) => {
        const href = $(el).attr('href');
        if (!href) return;
        const locked = $(el).hasClass('vip') || $(el).attr('data-locked') === 'true';
        refs.push({
          no: idx + 1,
          title: $(el).text().trim() || `第${idx + 1}章`,
          url: new URL(href, url).toString(),
          locked,
        });
      });
      return refs;
    },
    async fetchChapter(ref: ChapterRef): Promise<string> {
      const html = await politeFetch(site, ref.url, fetchOpts);
      return cleanChapterHtml(html, '#content, .txtnav');
    },
  };
}
