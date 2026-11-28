import type { BibleEntry, StudioProject } from '@novelverse/shared';

export function buildVisualBiblePrompt(
  project: StudioProject,
  bible: BibleEntry[],
  styleHint?: string,
) {
  return {
    system:
      'Tạo Visual Bible bằng tiếng Anh (phục vụ AI tạo ảnh) gồm visual_style (medium, line, palette, lighting, mood, style_prompt, negative_prompt — không nhắc tên nghệ sĩ bản quyền hay NSFW) và character_cards cho từng nhân vật. Trả về JSON.',
    content: JSON.stringify({
      title: project.title,
      genres: project.genres,
      styleHint: styleHint ?? '',
      characters: bible
        .filter((b) => b.kind === 'character' && b.suggestionState !== 'dropped')
        .map((b) => ({ id: b.id, title: b.title, body: b.body })),
      styles: bible
        .filter((b) => (b.kind === 'style' || b.kind === 'visual_style') && b.suggestionState !== 'dropped')
        .map((b) => ({ title: b.title, body: b.body })),
    }),
  };
}

export function buildCoverPromptsPrompt(project: StudioProject) {
  return {
    system:
      'Đề xuất 3–4 ý tưởng ảnh bìa (options: [{ scene, character_ids, note }]) bằng tiếng Anh mô tả cảnh biểu tượng nhất cho bìa sách. Trả về JSON.',
    content: JSON.stringify({
      title: project.title,
      synopsis: project.synopsis ?? '',
      visualStyle: project.visualStyle,
      characterIds: project.characterCards.map((c) => c.character_id),
    }),
  };
}
