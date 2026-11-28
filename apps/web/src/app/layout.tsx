import type { ReactNode } from 'react';
import type { Session } from '../data/auth.js';

interface AppLayoutProps {
  session: Session;
  currentPath: string;
  onNavigate: (path: string) => void;
  onSignOut: () => void;
  headerStatus?: ReactNode;
  children: ReactNode;
}

const NAV_LINKS = [
  { href: '/', label: 'Thư viện' },
  { href: '/shelf', label: 'Tủ truyện' },
  { href: '/profile', label: 'Hồ sơ' },
];

const OWNER_LINKS = [
  { href: '/studio', label: 'Studio' },
  { href: '/owner/skills', label: 'Skills' },
  { href: '/owner/members', label: 'Thành viên' },
  { href: '/owner/inbox', label: 'Nhập file' },
  { href: '/owner/import', label: 'Nhập web' },
  { href: '/owner/stories', label: 'Quản trị' },
  { href: '/owner/jobs', label: 'Bảng việc' },
  { href: '/owner/monitor', label: 'Giám sát' },
  { href: '/owner/settings', label: 'Cài đặt' },
];

export function AppLayout({
  session,
  currentPath,
  onNavigate,
  onSignOut,
  headerStatus,
  children,
}: AppLayoutProps) {
  const links = session.role === 'owner' ? [...NAV_LINKS, ...OWNER_LINKS] : NAV_LINKS;

  return (
    <>
      <header className="nv-header">
        <div className="nv-header-inner">
          <a
            href="/"
            className="nv-brand"
            onClick={(e) => {
              e.preventDefault();
              onNavigate('/');
            }}
          >
            NovelVerse
          </a>
          <nav className="nv-nav" aria-label="Điều hướng chính">
            {links.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={currentPath === item.href ? 'active' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(item.href);
                }}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {headerStatus}
            <button type="button" className="nv-btn" onClick={onSignOut}>
              Đăng xuất
            </button>
          </div>
        </div>
      </header>
      <main className="nv-main">{children}</main>
    </>
  );
}
