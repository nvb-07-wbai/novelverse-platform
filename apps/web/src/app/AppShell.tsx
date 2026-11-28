import type { ReactNode } from 'react';
import type { AuthState, Session } from '../data/auth.js';
import { LoginPage } from '../features/auth/LoginPage.js';
import { NotInvitedPage } from '../features/auth/NotInvitedPage.js';
import { RequireRole } from './guards.js';
import { AppLayout } from './layout.js';

interface AppShellProps {
  authState: AuthState;
  currentPath: string;
  onSignIn: () => void;
  onSignOut: () => void;
  onNavigate: (path: string) => void;
  headerStatus?: ReactNode;
  renderContent?: (session: Session, path: string) => ReactNode;
}

function DefaultRoutes({ session, path }: { session: Session; path: string }) {
  if (path.startsWith('/owner')) {
    return (
      <RequireRole session={session} role="owner">
        <section className="nv-card">
          <h1>Quản trị</h1>
          <p>Chọn mục quản trị ở thanh trên.</p>
        </section>
      </RequireRole>
    );
  }
  return (
    <section className="nv-card">
      <h1>Thư viện NovelVerse</h1>
      <p>Đang tải danh mục truyện…</p>
    </section>
  );
}

export function AppShell({
  authState,
  currentPath,
  onSignIn,
  onSignOut,
  onNavigate,
  headerStatus,
  renderContent,
}: AppShellProps) {
  if (authState.status === 'loading') {
    return (
      <main className="nv-main">
        <div className="nv-card nv-center-box">Đang kiểm tra phiên đăng nhập…</div>
      </main>
    );
  }
  if (authState.status === 'not_invited') {
    return <NotInvitedPage email={authState.email} onBackToLogin={onSignIn} />;
  }
  if (authState.status === 'signed_out') {
    return <LoginPage onSignIn={onSignIn} />;
  }

  return (
    <AppLayout
      session={authState.session}
      currentPath={currentPath}
      onNavigate={onNavigate}
      onSignOut={onSignOut}
      headerStatus={headerStatus}
    >
      {renderContent ? (
        renderContent(authState.session, currentPath)
      ) : (
        <DefaultRoutes session={authState.session} path={currentPath} />
      )}
    </AppLayout>
  );
}
