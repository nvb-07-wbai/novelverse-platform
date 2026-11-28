import { describe, expect, it } from 'vitest';
import { buildImagePrompt, sanitizeImagePromptText } from './imagePrompt.js';

describe('buildImagePrompt (T5.2, AC-10.2)', () => {
  it('filters blocklisted words and composes scene + character cards + visual style + aspect', () => {
    expect(sanitizeImagePromptText('hero portrait by Greg Rutkowski, nsfw, ink wash')).toBe(
      'hero portrait, ink wash',
    );

    const out = buildImagePrompt({
      scene: 'Sword cultivator standing on misty cliff',
      characterIds: ['ly_han'],
      aspect: '16:9',
      visualStyle: {
        medium: 'digital ink painting',
        line: 'fine brush',
        palette: 'jade and slate',
        lighting: 'moonlit rim light',
        mood: 'serene tension',
        style_prompt: 'wuxia concept art, studio ghibli influence',
        negative_prompt: 'text, watermark, gore',
      },
      characters: [
        {
          character_id: 'ly_han',
          appearance: 'young man with scar',
          outfit: 'azure daoist robe',
          signature: 'wooden sword',
          prompt_fragment: 'young East Asian swordsman in azure robe with left shoulder scar',
        },
        {
          character_id: 'other',
          appearance: 'elder',
          outfit: 'white robe',
          signature: 'fan',
          prompt_fragment: 'should not be included',
        },
      ],
    });

    expect(out.prompt).toContain('Sword cultivator standing on misty cliff');
    expect(out.prompt).toContain('young East Asian swordsman in azure robe');
    expect(out.prompt).not.toContain('should not be included');
    expect(out.prompt.toLowerCase()).not.toContain('studio ghibli');
    expect(out.prompt).toContain('--ar 16:9');
    expect(out.negativePrompt).not.toContain('gore');
  });
});
