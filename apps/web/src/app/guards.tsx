import type { ReactNode } from 'react';
import type { MemberRole } from '@novelverse/shared';
import type { Session } from '../data/auth.js';

interface RequireRoleProps {
  session: Session;
  role: MemberRole;
  children: ReactNode;
}

export function RequireRole({ session, role, children }: RequireRoleProps) {
  if (session.role !== role) {
    return (
      <section className="nv-card">
        <h2>Không có quyền truy cập</h2>
        <p>Khu vực này chỉ dành cho chủ thư viện.</p>
      </section>
    );
  }
  return <>{children}</>;
}
