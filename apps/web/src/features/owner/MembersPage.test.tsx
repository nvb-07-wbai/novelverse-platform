import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MembersPanel } from './MembersPage.js';

afterEach(() => {
  cleanup();
});

describe('MembersPanel (T1.5)', () => {
  it('shows drive revoke warning when revoked member still has driveShared = true (AC-01.3)', () => {
    render(
      <MembersPanel
        members={[
          {
            email: 'owner@example.com',
            role: 'owner',
            status: 'active',
            driveShared: true,
            invitedAt: '2026-11-27T00:00:00.000Z',
          },
          {
            email: 'ex@example.com',
            role: 'reader',
            status: 'revoked',
            driveShared: true,
            invitedAt: '2026-11-27T00:00:00.000Z',
          },
        ]}
        onInvite={vi.fn(async () => undefined)}
        onRevoke={vi.fn(async () => undefined)}
      />,
    );

    expect(screen.getByText(/chưa gỡ quyền Drive/i)).toBeInTheDocument();
  });
});
