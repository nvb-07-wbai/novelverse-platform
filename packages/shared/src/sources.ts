export interface SourceSiteInfo {
  site: string;
  name: string;
  domains: readonly string[];
  language: 'vi' | 'zh';
}

export const SOURCE_SITES: readonly SourceSiteInfo[] = [
  {
    site: 'faloo',
    name: 'Faloo (飞卢小说网 - ZH/GBK)',
    domains: ['b.faloo.com', 'wap.faloo.com', 'faloo.com'],
    language: 'zh',
  },
  {
    site: 'bientruyen',
    name: 'Biển Truyện (VI)',
    domains: ['bientruyen.com'],
    language: 'vi',
  },
  {
    site: 'truyenfull',
    name: 'Truyện Full (mẫu VI)',
    domains: ['truyenfull.vn', 'truyenfull.io'],
    language: 'vi',
  },
  {
    site: 'tangthuvien',
    name: 'Tàng Thư Viện (mẫu VI)',
    domains: ['truyen.tangthuvien.vn', 'tangthuvien.vn'],
    language: 'vi',
  },
  {
    site: 'biquge',
    name: 'Biquge (mẫu ZH/GBK)',
    domains: ['biquge.com', 'xbiquge.la', '69shuba.com'],
    language: 'zh',
  },
];

export function matchSourceSite(rawUrl: string): SourceSiteInfo | null {
  let host: string;
  try {
    host = new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  return (
    SOURCE_SITES.find((s) =>
      s.domains.some((d) => host === d || host.endsWith(`.${d}`)),
    ) ?? null
  );
}
