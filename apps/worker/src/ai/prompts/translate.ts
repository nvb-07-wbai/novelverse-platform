import type { GlossaryTerm } from '@novelverse/shared';

export function buildTranslatePrompt(
  sourceText: string,
  glossary: readonly GlossaryTerm[],
  styleNotes = 'Văn phong truyện tiên hiệp/huyền huyễn tiếng Việt mượt mà, dễ nghe.',
): { system: string; content: string } {
  const approved = glossary.filter((g) => g.status === 'approved');
  const glossaryBlock =
    approved.length > 0
      ? approved.map((g) => `- ${g.source} => ${g.target} (${g.type})`).join('\n')
      : '(Chưa có thuật ngữ cố định)';

  const system = [
    'Bạn là dịch giả tiểu thuyết Trung-Việt chuyên nghiệp.',
    styleNotes,
    'BẮT BUỘC dùng chính xác bản dịch trong bảng thuật ngữ dưới đây khi gặp từ gốc:',
    glossaryBlock,
    'Trả về JSON đúng dạng: {"translated_text": string, "new_terms": [{"source": string, "target": string, "type": "person"|"place"|"skill"|"realm"|"item"|"other"}]}.',
  ].join('\n');

  return { system, content: sourceText };
}
