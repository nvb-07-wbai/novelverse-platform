import type { SourceAdapter } from './adapter.js';
import { bientruyenAdapter } from './sites/bientruyen.js';
import { biqugeAdapter } from './sites/biquge.js';
import { falooAdapter } from './sites/faloo.js';
import { tangthuvienAdapter } from './sites/tangthuvien.js';
import { truyenfullAdapter } from './sites/truyenfull.js';

export const BUILTIN_ADAPTERS: readonly SourceAdapter[] = [
  falooAdapter(),
  bientruyenAdapter(),
  truyenfullAdapter(),
  tangthuvienAdapter(),
  biqugeAdapter(),
];

export function adapterFor(
  rawUrl: string,
  adapters: readonly SourceAdapter[] = BUILTIN_ADAPTERS,
): SourceAdapter | null {
  let hostname: string;
  try {
    hostname = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }

  for (const adapter of adapters) {
    const matched = adapter.domains.some((domain) => {
      const d = domain.toLowerCase();
      return hostname === d || hostname.endsWith(`.${d}`);
    });
    if (matched) return adapter;
  }
  return null;
}

export function adapterBySite(
  site: string,
  adapters: readonly SourceAdapter[] = BUILTIN_ADAPTERS,
): SourceAdapter | null {
  return adapters.find((a) => a.site === site) ?? null;
}
