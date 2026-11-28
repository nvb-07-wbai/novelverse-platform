import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../app/AppShell.js';
import { RequireRole } from '../../app/guards.js';
import type { AuthState } from '../../data/auth.js';
import { LoginPage } from './LoginPage.js';

afterEach(() => {
  cleanup();
});

describe('web auth & role guards (T1.3)', () => {
  it('shows NotInvitedPage when authenticated user is not an active member (AC-01.1)', () => {
    const state: AuthState = { status: 'not_invited', email: 'stranger@example.com' };
    render(
      <AppShell
        authState={state}
        currentPath="/"
        onSignIn={vi.fn()}
        onSignOut={vi.fn()}
        onNavigate={vi.fn()}
      />,
    );

    expect(screen.getByText('Bạn chưa được mời')).toBeInTheDocument();
    expect(screen.getByText(/stranger@example\.com/)).toBeInTheDocument();
  });

  it('prevents reader from rendering /owner/* routes', () => {
    render(
      <RequireRole
        session={{ uid: 'u1', email: 'reader@example.com', role: 'reader', displayName: 'Reader' }}
        role="owner"
      >
        <div>Khu vực quản trị Owner</div>
      </RequireRole>,
    );

    expect(screen.queryByText('Khu vực quản trị Owner')).not.toBeInTheDocument();
    expect(screen.getByText(/Không có quyền truy cập/)).toBeInTheDocument();
  });

  it('shows Safari tab recommendation on iOS user agent (F1.4)', () => {
    render(
      <LoginPage
        onSignIn={vi.fn()}
        userAgent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15"
      />,
    );

    expect(screen.getByText(/tab Safari/i)).toBeInTheDocument();
  });
});
