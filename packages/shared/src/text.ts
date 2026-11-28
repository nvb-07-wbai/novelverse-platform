// Strips control characters (keeping \n and \t), zero-width, and bidi overrides (SEC-40).
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF\u202A-\u202E\u2066-\u2069]/g;
const DEFAULT_CHAPTER_RE = /^(?:Chương|Quyển|Hồi|Chapter)\s+\d+(?:[:.\-–—\s].*)?$/i;

export function normalizeText(input: string): string {
  return input
    .replace(/\r\n?/g, '\n')
    .replace(UNSAFE_CHARS_RE, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function splitLongPiece(piece: string, maxChars: number): string[] {
  const words = piece.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let current = '';

  for (const word of words) {
    if (word.length > maxChars) {
      if (current) {
        out.push(current);
        current = '';
      }
      for (let i = 0; i < word.length; i += maxChars) {
        out.push(word.slice(i, i + maxChars));
      }
      continue;
    }
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      out.push(current);
      current = word;
    }
  }
  if (current) out.push(current);
  return out;
}

export function splitSentences(input: string, maxChars: number): string[] {
  if (maxChars <= 0) throw new RangeError('maxChars must be positive');
  const cleaned = normalizeText(input).replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];

  const sentences = cleaned.split(/(?<=[.!?…。」』”])\s+/u).filter(Boolean);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = '';
      }
      chunks.push(...splitLongPiece(sentence, maxChars));
      continue;
    }
    const candidate = current ? `${current} ${sentence}` : sentence;
    if (candidate.length <= maxChars) {
      current = candidate;
    } else {
      chunks.push(current);
      current = sentence;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function splitTxtChapters(
  input: string,
  pattern: RegExp = DEFAULT_CHAPTER_RE,
): { title: string; text: string }[] {
  const matcher = new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''));
  const lines = normalizeText(input).split('\n');
  const chapters: { title: string; text: string }[] = [];
  let currentTitle: string | null = null;
  let bodyLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed && matcher.test(trimmed)) {
      if (currentTitle !== null) {
        chapters.push({ title: currentTitle, text: bodyLines.join('\n').trim() });
      }
      currentTitle = trimmed;
      bodyLines = [];
    } else if (currentTitle !== null) {
      bodyLines.push(line);
    }
  }
  if (currentTitle !== null) {
    chapters.push({ title: currentTitle, text: bodyLines.join('\n').trim() });
  }
  return chapters;
}
