import type { CharacterCard, VisualStyle } from './schemas/studio.js';

export const IMAGE_PROMPT_BLOCKLIST = [
  'nsfw',
  'nude',
  'nudity',
  'explicit',
  'gore',
  'bloodbath',
  'erotic',
  'lolicon',
  'shota',
  'by greg rutkowski',
  'studio ghibli',
  'makoto shinkai',
  'wlop',
] as const;

export function sanitizeImagePromptText(input: string): string {
  let out = input.trim();
  for (const blocked of IMAGE_PROMPT_BLOCKLIST) {
    const re = new RegExp(blocked.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
    out = out.replace(re, '').replace(/\s{2,}/g, ' ').replace(/,\s*,/g, ',');
  }
  return out.replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/^[,\s]+|[,\s]+$/g, '');
}

export function buildImagePrompt(params: {
  visualStyle?: VisualStyle;
  characters: CharacterCard[];
  characterIds?: string[];
  scene: string;
  aspect: '16:9' | '2:3' | '1:1';
}): { prompt: string; negativePrompt: string } {
  const wanted = new Set((params.characterIds ?? []).map((id) => id.toLowerCase()));
  const matchedChars = wanted.size > 0
    ? params.characters.filter((c) => wanted.has(c.character_id.toLowerCase()))
    : [];

  const segments = [
    sanitizeImagePromptText(params.scene),
    ...matchedChars.map((c) => sanitizeImagePromptText(c.prompt_fragment)),
    params.visualStyle ? sanitizeImagePromptText(params.visualStyle.style_prompt) : '',
    params.visualStyle
      ? sanitizeImagePromptText(
          `${params.visualStyle.medium}, ${params.visualStyle.line}, ${params.visualStyle.palette}, ${params.visualStyle.lighting}, ${params.visualStyle.mood}`,
        )
      : '',
    `--ar ${params.aspect}`,
  ].filter(Boolean);

  const negativeBase = params.visualStyle?.negative_prompt
    ? sanitizeImagePromptText(params.visualStyle.negative_prompt)
    : 'text, watermark, signature, blurry, deformed hands';

  return {
    prompt: segments.join(', '),
    negativePrompt: negativeBase,
  };
}
