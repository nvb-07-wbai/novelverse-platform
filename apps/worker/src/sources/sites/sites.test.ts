import { describe, expect, it, vi } from 'vitest';
import { bientruyenAdapter } from './bientruyen.js';
import { biqugeAdapter } from './biquge.js';
import { falooAdapter } from './faloo.js';
import { tangthuvienAdapter } from './tangthuvien.js';
import { truyenfullAdapter } from './truyenfull.js';

describe('Site adapters (T0.7, T3.2)', () => {
  it('parses truyenfull story, toc (with locked flags), and clean chapter HTML', async () => {
    const storyHtml = `
      <html><body>
        <h3 class="title">Phàm Nhân Tu Tiên</h3>
        <div class="info"><a itemprop="author">Vong Ngữ</a><a itemprop="genre">Tiên Hiệp</a><span class="text-primary">Đang ra</span></div>
        <div class="desc-text">Hành trình tu tiên.</div>
      </body></html>
    `;
    const tocHtml = `
      <html><body>
        <ul class="list-chapter">
          <li><a href="https://truyenfull.vn/pntt/chuong-1/">Chương 1: Khởi đầu</a></li>
          <li class="vip"><a href="https://truyenfull.vn/pntt/chuong-2/">Chương 2: VIP</a></li>
        </ul>
      </body></html>
    `;
    const chapHtml = `<html><body><div id="chapter-c"><p>Nội dung sạch.</p><script>bad()</script></div></body></html>`;

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(storyHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(tocHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(chapHtml, { status: 200 }));

    const adapter = truyenfullAdapter({ fetchImpl: fetchFn, sleep: async () => undefined });
    const meta = await adapter.fetchStory('https://truyenfull.vn/pntt/');
    expect(meta.title).toBe('Phàm Nhân Tu Tiên');
    expect(meta.author).toBe('Vong Ngữ');
    expect(meta.language).toBe('vi');

    const refs = await adapter.listChapters('https://truyenfull.vn/pntt/');
    expect(refs).toHaveLength(2);
    expect(refs[0]?.locked).toBe(false);
    expect(refs[1]?.locked).toBe(true);

    const text = await adapter.fetchChapter(refs[0]!);
    expect(text).toBe('Nội dung sạch.');
  });

  it('parses tangthuvien story, toc, and chapter', async () => {
    const storyHtml = `
      <html><body>
        <div class="book-info"><h1>Ngã Dục Phong Thiên</h1><a class="author">Nhĩ Căn</a><span class="status">Hoàn thành</span></div>
        <div class="book-intro"><p>Giới thiệu truyện</p></div>
      </body></html>
    `;
    const tocHtml = `
      <html><body>
        <ul class="cf">
          <li><a href="https://truyen.tangthuvien.vn/doc-truyen/c1">Chương 1</a></li>
          <li data-locked="true"><a href="https://truyen.tangthuvien.vn/doc-truyen/c2">Chương 2</a></li>
        </ul>
      </body></html>
    `;
    const chapHtml = `<html><body><div class="box-chap"><p>Mạnh Hạo bước ra.</p></div></body></html>`;

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(storyHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(tocHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(chapHtml, { status: 200 }));

    const adapter = tangthuvienAdapter({ fetchImpl: fetchFn, sleep: async () => undefined });
    const meta = await adapter.fetchStory('https://truyen.tangthuvien.vn/doc-truyen/ndpt');
    expect(meta.status).toBe('completed');
    const refs = await adapter.listChapters('https://truyen.tangthuvien.vn/doc-truyen/ndpt');
    expect(refs[1]?.locked).toBe(true);
    expect(await adapter.fetchChapter(refs[0]!)).toBe('Mạnh Hạo bước ra.');
  });

  it('parses biquge GBK Chinese HTML accurately', async () => {
    const storyHtml = `<html><head><meta charset="utf-8"></head><body><div id="info"><h1>凡人修仙传</h1><p>作 者：忘语</p></div><div id="intro">修仙之路</div></body></html>`;
    const tocHtml = `<html><body><div id="list"><dl><dd><a href="/book/1/1.html">第一章</a></dd></dl></div></body></html>`;
    const gbkChap = Buffer.from([
      ...Buffer.from('<html><head><meta charset="gbk"></head><body><div id="content">'),
      0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2, 0x20, 0xcf, 0xc9, 0xc2, 0xb7, // 第一章 仙路
      ...Buffer.from('</div></body></html>'),
    ]);

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(storyHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(tocHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(gbkChap, { status: 200, headers: { 'content-type': 'text/html; charset=gbk' } }));

    const adapter = biqugeAdapter({ fetchImpl: fetchFn, sleep: async () => undefined });
    const meta = await adapter.fetchStory('https://biquge.com/book/1/');
    expect(meta.language).toBe('zh');
    expect(meta.author).toBe('忘语');
    const refs = await adapter.listChapters('https://biquge.com/book/1/');
    expect(refs[0]?.url).toBe('https://biquge.com/book/1/1.html');
    expect(await adapter.fetchChapter(refs[0]!)).toBe('第一章 仙路');
  });

  it('parses faloo GBK story, free vs DivVip chapters, and blocks VIP paywall cleanly', async () => {
    const storyHtml = `
      <html><head><meta charset="utf-8"></head><body>
        <h1>万界盘点</h1>
        <div class="C-One"><a>飞卢首页</a><a>同人小说</a><a>动漫同人</a></div>
        <div class="authorInfo">脑洞筑梦师：幽兰翰墨飞卢LV.14作家</div>
        <div class="T-L-T-Img"><img src="//img.faloo.com/cover.jpg" /></div>
        <div class="T-L-T-Content">天幕降临诸天。</div>
        <div class="C-Fo-Z-Mulu">
          <div class="DivTd3"><a href="//b.faloo.com/1484744_1.html" title="第一章 天幕">01 天幕</a></div>
          <div class="DivVip viph2"><h2>VIP章节部分</h2></div>
          <div class="DivTd"><a href="//b.faloo.com/1484744_25.html" title="第二十五章 VIP">25 VIP</a></div>
        </div>
      </body></html>
    `;
    const freeChap = `<html><body><div class="noveContent"><p>北斗星域，东荒。</p><script>bad()</script></div></body></html>`;
    const vipChap = `<html><body><div class="noveContent">试读</div><div>您尚未登录，请订阅本章节</div></body></html>`;

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(storyHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(storyHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(freeChap, { status: 200 }))
      .mockResolvedValueOnce(new Response(vipChap, { status: 200 }));

    const adapter = falooAdapter({ fetchImpl: fetchFn, sleep: async () => undefined });
    const meta = await adapter.fetchStory('https://b.faloo.com/1484744.html');
    expect(meta.title).toBe('万界盘点');
    expect(meta.author).toBe('幽兰翰墨');
    expect(meta.sourceTags).toEqual(['同人小说', '动漫同人']);
    expect(meta.coverUrl).toBe('https://img.faloo.com/cover.jpg');
    expect(meta.language).toBe('zh');

    const refs = await adapter.listChapters('https://b.faloo.com/1484744.html');
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({ no: 1, url: 'https://b.faloo.com/1484744_1.html', locked: false });
    expect(refs[1]).toMatchObject({ no: 2, url: 'https://b.faloo.com/1484744_25.html', locked: true });

    expect(await adapter.fetchChapter(refs[0]!)).toBe('北斗星域，东荒。');
    await expect(adapter.fetchChapter(refs[1]!)).rejects.toMatchObject({ code: 'SOURCE_BLOCKED' });
  });

  it('parses bientruyen story, deduplicates TOC chapters, cleans body, and blocks VIP chapter', async () => {
    const storyHtml = `
      <html><head>
        <meta property="og:image" content="https://cdn.bientruyen.com/cover.webp" />
        <meta name="description" content="Giới thiệu ngắn." />
      </head><body>
        <h1>Đại Lão Huyền Học - Cẩm Triều Triều</h1>
        <a href="/the-loai/linh-di">Linh Dị</a>
        <a href="/the-loai/huyen-hoc">Huyền Học</a>
        <span>Hoàn thành</span>
        <p>Văn án chi tiết về hành trình trừ tà và phá giải phong thủy của nữ chính huyền môn.</p>
        <a href="/truyen/dlhh/chuong/1"><span class="line-clamp-1">Chương 1</span></a>
        <a href="/truyen/dlhh/chuong/1">Đọc</a>
        <a href="/truyen/dlhh/chuong/2"><span class="line-clamp-1">Chương 2</span></a>
      </body></html>
    `;
    const freeChap = `<html><body><article id="reader-root"><div class="chapter-content"><p>Đoạn một.</p><p>Đoạn hai.</p></div></article></body></html>`;
    const vipChap = `<html><body><article id="reader-root"><div>Vui lòng đăng nhập để đọc chương VIP.</div></article></body></html>`;

    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(storyHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(storyHtml, { status: 200 }))
      .mockResolvedValueOnce(new Response(freeChap, { status: 200 }))
      .mockResolvedValueOnce(new Response(vipChap, { status: 200 }));

    const adapter = bientruyenAdapter({ fetchImpl: fetchFn, sleep: async () => undefined });
    const meta = await adapter.fetchStory('https://bientruyen.com/truyen/dlhh');
    expect(meta.title).toBe('Đại Lão Huyền Học');
    expect(meta.author).toBe('Cẩm Triều Triều');
    expect(meta.status).toBe('completed');
    expect(meta.sourceTags).toEqual(['Linh Dị', 'Huyền Học']);
    expect(meta.language).toBe('vi');

    const refs = await adapter.listChapters('https://bientruyen.com/truyen/dlhh');
    expect(refs).toHaveLength(2);
    expect(refs[0]).toMatchObject({ no: 1, title: 'Chương 1', url: 'https://bientruyen.com/truyen/dlhh/chuong/1', locked: false });

    expect(await adapter.fetchChapter(refs[0]!)).toBe('Đoạn một.\nĐoạn hai.');
    await expect(adapter.fetchChapter(refs[1]!)).rejects.toMatchObject({ code: 'SOURCE_BLOCKED' });
  });
});
