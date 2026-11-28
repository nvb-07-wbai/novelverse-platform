import type { ErrorCode } from '@novelverse/shared';

export class SourceError extends Error {
  readonly code: Extract<ErrorCode, 'SOURCE_BLOCKED' | 'SOURCE_CHANGED' | 'TRANSIENT'>;
  readonly status?: number;

  constructor(
    code: Extract<ErrorCode, 'SOURCE_BLOCKED' | 'SOURCE_CHANGED' | 'TRANSIENT'>,
    message: string,
    status?: number,
  ) {
    super(message);
    this.name = 'SourceError';
    this.code = code;
    this.status = status;
  }
}

export interface PoliteFetchOptions {
  minDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
}

const MIN_POLITE_DELAY_MS = 2500;
const USER_AGENT = 'NovelVerse/0.1 (+personal-library; no-bypass)';
const CAPTCHA_RE =
  /(?:cf-chl-|g-recaptcha|hcaptcha|cf-turnstile|please verify you are human|<title>\s*Attention Required|id=["']captcha|class=["'][^"']*\bcaptcha\b)/i;

const lastRequestAtBySite = new Map<string, number>();
const siteQueueTail = new Map<string, Promise<void>>();

export function resetPoliteFetchState(): void {
  lastRequestAtBySite.clear();
  siteQueueTail.clear();
}

function detectCharset(bytes: Uint8Array, contentType: string | null): string {
  const headerMatch = contentType?.match(/charset=([^;\s]+)/i);
  if (headerMatch?.[1]) {
    const cs = headerMatch[1].trim().toLowerCase().replace(/["']/g, '');
    if (cs === 'gbk' || cs === 'gb2312' || cs === 'gb18030') return 'gb18030';
    return cs;
  }
  const headAscii = new TextDecoder('latin1').decode(bytes.subarray(0, 2048));
  const metaMatch = headAscii.match(/<meta[^>]+charset=["']?([a-z0-9_-]+)/i);
  if (metaMatch?.[1]) {
    const cs = metaMatch[1].toLowerCase();
    if (cs === 'gbk' || cs === 'gb2312' || cs === 'gb18030') return 'gb18030';
    return cs;
  }
  return 'utf-8';
}

export function decodeHtmlBuffer(bytes: Uint8Array, contentType: string | null = null): string {
  const encoding = detectCharset(bytes, contentType);
  try {
    return new TextDecoder(encoding).decode(bytes);
  } catch {
    return new TextDecoder('utf-8').decode(bytes);
  }
}

async function runSerialized<T>(site: string, task: () => Promise<T>): Promise<T> {
  const prev = siteQueueTail.get(site) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  siteQueueTail.set(site, current);
  await prev;
  try {
    return await task();
  } finally {
    release();
  }
}

export async function politeFetch(
  site: string,
  url: string,
  opts: PoliteFetchOptions = {},
): Promise<string> {
  return runSerialized(site, async () => {
    const nowFn = opts.now ?? Date.now;
    const sleepFn = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const fetchFn = opts.fetchImpl ?? fetch;
    const minDelay = Math.max(MIN_POLITE_DELAY_MS, opts.minDelayMs ?? MIN_POLITE_DELAY_MS);

    const lastAt = lastRequestAtBySite.get(site);
    if (lastAt !== undefined) {
      const waitMs = lastAt + minDelay - nowFn();
      if (waitMs > 0) await sleepFn(waitMs);
    }

    lastRequestAtBySite.set(site, nowFn());
    let res: Response;
    try {
      res = await fetchFn(url, {
        method: 'GET',
        credentials: 'omit',
        headers: { 'User-Agent': USER_AGENT },
      });
    } catch (err) {
      throw new SourceError('TRANSIENT', err instanceof Error ? err.message : 'Network error');
    }

    if (res.status === 403 || res.status === 429) {
      throw new SourceError('SOURCE_BLOCKED', `Source blocked request (${res.status})`, res.status);
    }
    if (res.status >= 500) {
      throw new SourceError('TRANSIENT', `Source server error (${res.status})`, res.status);
    }
    if (!res.ok) {
      throw new SourceError('SOURCE_CHANGED', `Unexpected status ${res.status} for ${url}`, res.status);
    }

    const buf = new Uint8Array(await res.arrayBuffer());
    const html = decodeHtmlBuffer(buf, res.headers.get('content-type'));
    if (CAPTCHA_RE.test(html)) {
      throw new SourceError('SOURCE_BLOCKED', 'Source returned a captcha or anti-bot challenge');
    }
    return html;
  });
}
