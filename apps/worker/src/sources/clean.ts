import * as cheerio from 'cheerio';
import { normalizeText } from '@novelverse/shared';

const AD_SELECTORS = 'script, style, iframe, noscript, ins, .ads, .ad, [class*="advert"]';

export function cleanChapterHtml(html: string, contentSelector = 'body'): string {
  const $ = cheerio.load(html);
  const root = $(contentSelector).first();
  const target = root.length > 0 ? root : $.root();

  target.find(AD_SELECTORS).remove();
  target.find('br').replaceWith('\n');
  target.find('p, div, li, h1, h2, h3, h4').each((_, el) => {
    $(el).append('\n');
  });

  const text = target
    .text()
    .split('\n')
    .map((line) => line.trim())
    .join('\n');

  return normalizeText(text);
}
