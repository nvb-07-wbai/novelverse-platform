import { describe, expect, it } from 'vitest';
import { normalizeText, splitSentences, splitTxtChapters } from './text.js';

describe('shared text utilities', () => {
  it('strips zero-width, bidi override, and control chars while normalizing newlines (SEC-40)', () => {
    const dirty = 'Xin\u200B chào\u202E!\r\nDòng\x00 2\rDòng 3\n\n\nDòng 4';
    expect(normalizeText(dirty)).toBe('Xin chào!\nDòng 2\nDòng 3\n\nDòng 4');
  });

  it('splits sentences into chunks <= maxChars without splitting words', () => {
    const sample =
      'Đây là một câu văn rất dài để kiểm tra hàm chia đoạn theo câu và từ sao cho không vượt quá giới hạn ký tự cho phép khi gửi sang bộ tổng hợp giọng nói. Câu thứ hai ngắn hơn một chút! Câu thứ ba kết thúc?';
    const chunks = splitSentences(sample, 60);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(60);
      expect(chunk.length).toBeGreaterThan(0);
    }
    expect(chunks.join(' ').replace(/\s+/g, ' ')).toBe(sample.replace(/\s+/g, ' '));
  });

  it('splits txt chapters cleanly from fixture headings', () => {
    const txt = [
      'Lời nói đầu bỏ qua',
      'Chương 1: Khởi đầu',
      'Nội dung chương một.',
      'Dòng hai chương một.',
      'Chương 2: Thử thách',
      'Nội dung chương hai.',
      'Chương 3 - Kết thúc',
      'Nội dung chương ba.',
    ].join('\n');

    const chapters = splitTxtChapters(txt);
    expect(chapters).toHaveLength(3);
    expect(chapters[0]).toEqual({
      title: 'Chương 1: Khởi đầu',
      text: 'Nội dung chương một.\nDòng hai chương một.',
    });
    expect(chapters[1]?.title).toBe('Chương 2: Thử thách');
    expect(chapters[2]?.title).toBe('Chương 3 - Kết thúc');
  });
});
