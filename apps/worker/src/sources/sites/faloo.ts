import * as cheerio from 'cheerio';
import type { ChapterRef, SourceAdapter, StoryMeta } from '../adapter.js';
import { cleanChapterHtml } from '../clean.js';
import { politeFetch, SourceError, type PoliteFetchOptions } from '../politeFetch.js';

const FALOO_VIP_PAYWALL_RE = /(?:您尚未登录|订阅本章节|成为VIP|本章节为VIP章节|需要\d+VIP点)/;

function parseFalooChapterOrder(url: string): number {
  const m = url.match(/_(\d+)\.html(?:$|\?)/i);
  return m?.[1] ? Number(m[1]) : 0;
}

export function falooAdapter(fetchOpts: PoliteFetchOptions = {}): SourceAdapter {
  const site = 'faloo';
  return {
    site,
    domains: ['b.faloo.com', 'wap.faloo.com', 'faloo.com'],
    minDelayMs: 2500,
    async fetchStory(url: string): Promise<StoryMeta> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);
      const title =
        $('h1').first().text().trim() ||
        $('meta[property="og:title"]').attr('content')?.trim() ||
        '未知书名';

      const authorRaw = $('.authorInfo').first().text().replace(/\s+/g, ' ').trim();
      const authorClean = authorRaw
        .replace(/^[^：:]+[：:]\s*/, '')
        .replace(/飞卢LV\.\d+.*$/i, '')
        .trim();
      const author = authorClean || $('meta[name="author"]').attr('content')?.trim() || '佚名';

      const sourceTags = $('.C-One a, .T-L-O-Z-Box a[href*="y_"]')
        .map((_, el) => $(el).text().trim())
        .get()
        .filter((t) => Boolean(t) && !t.includes('飞卢首页') && !t.includes('飞卢小说网') && t !== title);

      const statusText = $('.T-L-O-Z-Box, .C-Fo-Z-Mulu').text();
      const status = /全本|完结|已完结/.test(statusText) ? 'completed' : 'ongoing';
      const description = cleanChapterHtml($('.T-L-T-Content, #intro').html() ?? '', 'body');
      const rawCover =
        $('img[src*="cover"], .T-L-T-Img img').first().attr('src') ??
        $('meta[property="og:image"]').attr('content') ??
        undefined;
      const coverUrl = rawCover ? new URL(rawCover.startsWith('//') ? `https:${rawCover}` : rawCover, url).toString() : undefined;

      return { title, author, description, coverUrl, sourceTags: [...new Set(sourceTags)], status, language: 'zh' };
    },
    async listChapters(url: string): Promise<ChapterRef[]> {
      const html = await politeFetch(site, url, fetchOpts);
      const $ = cheerio.load(html);

      const container = $('.C-Fo-Z-Mulu, #mulu').first();
      const selector =
        '.DivVip, .viph2, img.vipimg, img[src*="vip"], .DivTd3 a[href], .DivTd a[href], .pdLeft11 a[href]';
      const nodes = container.length > 0 ? container.find(selector) : $(selector);
      const hasVipSection = nodes.filter('.DivVip, .viph2, img.vipimg, img[src*="vip"]').length > 0;

      const byUrl = new Map<string, ChapterRef>();
      let seenVipMarker = false;
      nodes.each((_, el) => {
        const $el = $(el);
        if ($el.is('.DivVip, .viph2, img.vipimg, img[src*="vip"]')) {
          seenVipMarker = true;
          return;
        }
        const href = $el.attr('href');
        if (!href || !/_\d+\.html/i.test(href)) return;
        const normalizedHref = href.startsWith('//') ? `https:${href}` : href;
        const absUrl = new URL(normalizedHref, url).toString();
        if (byUrl.has(absUrl)) return;

        const parentIsFreeTd3 = $el.closest('.DivTd3').length > 0;
        const locked =
          seenVipMarker ||
          (hasVipSection && !parentIsFreeTd3) ||
          $el.hasClass('vip') ||
          $el.closest('.vip, .DivVip').length > 0 ||
          $el.attr('data-locked') === 'true';

        byUrl.set(absUrl, {
          no: parseFalooChapterOrder(absUrl) || byUrl.size + 1,
          title: $el.attr('title')?.trim() || $el.text().trim() || `第${byUrl.size + 1}章`,
          url: absUrl,
          locked,
        });
      });

      return [...byUrl.values()]
        .sort((a, b) => a.no - b.no)
        .map((ref, idx) => ({ ...ref, no: idx + 1 }));
    },
    async fetchChapter(ref: ChapterRef): Promise<string> {
      const html = await politeFetch(site, ref.url, fetchOpts);
      if (FALOO_VIP_PAYWALL_RE.test(html)) {
        throw new SourceError('SOURCE_BLOCKED', `Faloo chapter requires VIP login/subscription: ${ref.url}`);
      }
      const $ = cheerio.load(html);
      const contentEl = $('.noveContent, #content').first();
      if (contentEl.length === 0) {
        throw new SourceError('SOURCE_CHANGED', `Missing .noveContent at ${ref.url}`);
      }
      const text = cleanChapterHtml(contentEl.html() ?? '', 'body');
      if (!text) {
        throw new SourceError('SOURCE_CHANGED', `Empty chapter body at ${ref.url}`);
      }
      return text;
    },
  };
}
