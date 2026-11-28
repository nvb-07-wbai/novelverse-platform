import type { Tag } from '@novelverse/shared';

export function buildSuggestTagsPrompt(
  title: string,
  description: string,
  existingTags: readonly Tag[],
): { system: string; content: string } {
  const tagList = existingTags.map((t) => `${t.id}: ${t.name} (${t.group})`).join('\n');
  const system = [
    'Phân tích tên và mô tả truyện để gợi ý tag tiếng Việt phù hợp.',
    'Ưu tiên dùng id có sẵn nếu khớp:',
    tagList || '(Chưa có tag sẵn)',
    'Trả về JSON: {"tags": [{"id"?: string, "name": string, "group": "genre"|"setting"|"protagonist"|"trope"|"tone"|"custom", "confidence": number}]}.',
  ].join('\n');

  return { system, content: `Tên truyện: ${title}\nMô tả: ${description}` };
}
