import { describe, expect, it, vi } from 'vitest';
import type { SourceAdapter } from './adapter.js';
import { cleanChapterHtml } from './clean.js';
import { decodeHtmlBuffer, politeFetch, resetPoliteFetchState, SourceError } from './politeFetch.js';
import { adapterFor } from './registry.js';

describe('worker sources (T0.7)', () => {
  it('enforces >= 2500ms delay between consecutive requests to the same site (AC-06.3)', async () => {
    resetPoliteFetchState();
    let clock = 10_000;
    const sleeps: number[] = [];
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response('<html><body>ok</body></html>', { status: 200 }));

    const opts = {
      now: () => clock,
      sleep: async (ms: number) => {
        sleeps.push(ms);
        clock += ms;
      },
      fetchImpl,
    };

    await politeFetch('site-a', 'https://example.com/1', opts);
    clock += 400; // only 400ms elapsed
    await politeFetch('site-a', 'https://example.com/2', opts);

    expect(sleeps).toEqual([2100]);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('throws SOURCE_BLOCKED on 403, 429, or captcha HTML without retrying', async () => {
    resetPoliteFetchState();
    const fetch403 = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('forbidden', { status: 403 }));
    await expect(
      politeFetch('site-b', 'https://example.com/403', { fetchImpl: fetch403 }),
    ).rejects.toMatchObject({ name: 'SourceError', code: 'SOURCE_BLOCKED' });
    expect(fetch403).toHaveBeenCalledTimes(1);

    resetPoliteFetchState();
    const fetchCaptcha = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('<html><body><div class="g-recaptcha"></div></body></html>', { status: 200 }),
      );
    await expect(
      politeFetch('site-b', 'https://example.com/cap', { fetchImpl: fetchCaptcha }),
    ).rejects.toBeInstanceOf(SourceError);

    resetPoliteFetchState();
    const benign = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response('<html><body><p>Bình luận không cần captcha.</p></body></html>', { status: 200 }),
      );
    await expect(politeFetch('site-b', 'https://example.com/ok', { fetchImpl: benign })).resolves.toContain(
      'Bình luận',
    );
  });

  it('decodes GBK / GB18030 Chinese HTML accurately (Review Focus 1)', () => {
    // "第一章 仙路" in GBK: B5 DA D2 BB D5 C2 20 CF C9 C2 B7
    const gbkBytes = Buffer.from([
      ...Buffer.from('<html><head><meta charset="gbk"></head><body>'),
      0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2, 0x20, 0xcf, 0xc9, 0xc2, 0xb7,
      ...Buffer.from('</body></html>'),
    ]);
    const decoded = decodeHtmlBuffer(gbkBytes, 'text/html; charset=gbk');
    expect(decoded).toContain('第一章 仙路');
  });

  it('cleans chapter HTML by removing scripts, ads, and unsafe chars', () => {
    const html = `
      <div class="chapter-content">
        <p>Đoạn một\u200B có nội dung.</p>
        <script>alert("xss")</script>
        <div class="ads">Quảng cáo đọc truyện tại xyz</div>
        <p>Đoạn hai tiếp theo.</p>
      </div>
    `;
    const clean = cleanChapterHtml(html, '.chapter-content');
    expect(clean).not.toContain('<script>');
    expect(clean).not.toContain('alert');
    expect(clean).not.toContain('Quảng cáo');
    expect(clean).not.toContain('\u200B');
    expect(clean).toContain('Đoạn một có nội dung.');
    expect(clean).toContain('Đoạn hai tiếp theo.');
  });

  it('resolves adapter by hostname including subdomains', () => {
    const fakeAdapter: SourceAdapter = {
      site: 'demo',
      domains: ['example.com'],
      minDelayMs: 2500,
      fetchStory: async () => ({
        title: '',
        author: '',
        description: '',
        sourceTags: [],
        status: 'unknown',
        language: 'vi',
      }),
      listChapters: async () => [],
      fetchChapter: async () => '',
    };

    expect(adapterFor('https://m.example.com/book/1', [fakeAdapter])?.site).toBe('demo');
    expect(adapterFor('https://notexample.com/book/1', [fakeAdapter])).toBeNull();
    expect(adapterFor('https://b.faloo.com/1484744.html')?.site).toBe('faloo');
    expect(adapterFor('https://wap.faloo.com/1484744.html')?.site).toBe('faloo');
    expect(adapterFor('https://bientruyen.com/truyen/abc')?.site).toBe('bientruyen');
  });
});
