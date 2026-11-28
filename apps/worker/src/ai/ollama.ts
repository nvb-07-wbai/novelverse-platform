import type { GlossaryTerm } from '@novelverse/shared';
import { JobError } from '../runner/handlers.js';

export async function translateWithOllama(
  text: string,
  glossary: readonly GlossaryTerm[],
  model = process.env.OLLAMA_TRANSLATE_MODEL ?? 'qwen2.5:7b',
  opts: { baseUrl?: string; fetchImpl?: typeof fetch } = {},
): Promise<string> {
  const baseUrl = (opts.baseUrl ?? process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434').replace(/\/+$/, '');
  const fetchFn = opts.fetchImpl ?? fetch;
  const glossaryLines = glossary
    .filter((g) => g.status === 'approved')
    .map((g) => `${g.source} -> ${g.target}`)
    .join('\n');

  const prompt = [
    'Dịch đoạn truyện sau sang tiếng Việt tự nhiên, giữ nguyên nghĩa và tên riêng theo bảng thuật ngữ:',
    glossaryLines ? `Thuật ngữ:\n${glossaryLines}` : '',
    `<content>\n${text}\n</content>`,
  ]
    .filter(Boolean)
    .join('\n\n');

  let res: Response;
  try {
    res = await fetchFn(`${baseUrl}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt, stream: false }),
      signal: AbortSignal.timeout(120_000),
    });
  } catch (err) {
    throw new JobError('TRANSIENT', err instanceof Error ? err.message : 'Ollama unreachable');
  }

  if (!res.ok) {
    throw new JobError('TRANSIENT', `Ollama returned HTTP ${res.status}`);
  }
  const data = (await res.json()) as { response?: string };
  if (!data.response) {
    throw new JobError('MODEL_OUTPUT_INVALID', 'Ollama returned empty response');
  }
  return data.response.trim();
}
