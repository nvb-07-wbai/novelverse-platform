import { useState } from 'react';
import type { MemberRole } from '@novelverse/shared';
import { signOut } from '../../data/auth.js';
import { deleteMyData } from '../../data/progress.js';

interface ProfilePanelProps {
  email: string;
  role: MemberRole;
  onDeleteMyData: () => Promise<void>;
}

export function ProfilePanel({ email, role, onDeleteMyData }: ProfilePanelProps) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function handleConfirm() {
    setBusy(true);
    try {
      await onDeleteMyData();
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <section className="nv-card" style={{ maxWidth: 560 }}>
      <h1 style={{ marginTop: 0 }}>Hồ sơ cá nhân</h1>
      <p>
        <strong>Email:</strong> {email}
      </p>
      <p>
        <strong>Vai trò:</strong> {role}
      </p>
      <hr style={{ border: 0, borderTop: '1px solid var(--nv-border)', margin: '18px 0' }} />
      <h3>Quyền riêng tư (SEC-61)</h3>
      <p style={{ color: 'var(--nv-ink-muted)' }}>
        Xóa toàn bộ hồ sơ, tủ truyện và tiến độ đọc/nghe của bạn khỏi Firestore.
      </p>
      {!confirming ? (
        <button type="button" className="nv-btn nv-btn-danger" onClick={() => setConfirming(true)}>
          Xóa dữ liệu của tôi
        </button>
      ) : (
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="nv-btn nv-btn-danger" disabled={busy} onClick={() => void handleConfirm()}>
            Xác nhận xóa toàn bộ dữ liệu cá nhân
          </button>
          <button type="button" className="nv-btn" disabled={busy} onClick={() => setConfirming(false)}>
            Hủy
          </button>
        </div>
      )}
    </section>
  );
}

export function ProfilePage({ email, role }: { email: string; role: MemberRole }) {
  return (
    <ProfilePanel
      email={email}
      role={role}
      onDeleteMyData={async () => {
        await deleteMyData();
        await signOut();
      }}
    />
  );
}
