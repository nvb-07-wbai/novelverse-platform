import { useEffect, useState, type FormEvent } from 'react';
import { jobId, type Member } from '@novelverse/shared';
import { enqueue } from '../../data/jobs.js';
import { inviteMember, listMembers, revokeMember } from '../../data/members.js';

interface MembersPanelProps {
  members: Member[];
  onInvite: (email: string) => Promise<void>;
  onRevoke: (email: string) => Promise<void>;
}

export function MembersPanel({ members, onInvite, onRevoke }: MembersPanelProps) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pendingUnshare = members.filter((m) => m.status === 'revoked' && m.driveShared);
  const pendingShare = members.filter((m) => m.status === 'active' && !m.driveShared);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onInvite(email.trim());
      setEmail('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể mời email này.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="nv-card">
      <h1 style={{ marginTop: 0 }}>Thành viên thư viện</h1>

      {pendingUnshare.length > 0 && (
        <p className="nv-notice nv-notice-danger">
          Cảnh báo: {pendingUnshare.map((m) => m.email).join(', ')} đã bị thu hồi trên Firestore nhưng chưa gỡ quyền Drive. Hãy bật worker trên laptop.
        </p>
      )}
      {pendingShare.length > 0 && (
        <p className="nv-notice nv-notice-warn">
          Đang chờ worker chia sẻ thư mục Drive cho: {pendingShare.map((m) => m.email).join(', ')}.
        </p>
      )}

      <form onSubmit={handleSubmit} style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        <input
          type="email"
          required
          placeholder="Email Google của bạn bè..."
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          style={{ flex: 1, padding: '8px 10px', borderRadius: 8, border: '1px solid var(--nv-border)' }}
        />
        <button type="submit" className="nv-btn nv-btn-primary" disabled={busy}>
          Mời đọc truyện
        </button>
      </form>
      {error && <p className="nv-notice nv-notice-danger">{error}</p>}

      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr style={{ textAlign: 'left', borderBottom: '1px solid var(--nv-border)' }}>
            <th style={{ padding: '8px 4px' }}>Email</th>
            <th>Vai trò</th>
            <th>Trạng thái</th>
            <th>Drive</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {members.map((m) => (
            <tr key={m.email} style={{ borderBottom: '1px solid var(--nv-border)' }}>
              <td style={{ padding: '8px 4px' }}>{m.email}</td>
              <td>{m.role}</td>
              <td>{m.status === 'active' ? 'Hoạt động' : 'Đã thu hồi'}</td>
              <td>{m.driveShared ? 'Đã chia sẻ' : 'Chưa'}</td>
              <td style={{ textAlign: 'right' }}>
                {m.role !== 'owner' && m.status === 'active' && (
                  <button type="button" className="nv-btn nv-btn-danger" onClick={() => void onRevoke(m.email)}>
                    Thu hồi
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function MembersPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);

  async function refresh() {
    setLoading(true);
    try {
      setMembers(await listMembers());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleInvite(email: string) {
    await inviteMember(email);
    await enqueue('share_library', { email: email.toLowerCase() }, { id: jobId('share_library', [email.toLowerCase()]) });
    await refresh();
  }

  async function handleRevoke(email: string) {
    await revokeMember(email);
    await enqueue('unshare_library', { email: email.toLowerCase() }, { id: jobId('unshare_library', [email.toLowerCase()]) });
    await refresh();
  }

  if (loading) return <div className="nv-card">Đang tải danh sách thành viên…</div>;
  return <MembersPanel members={members} onInvite={handleInvite} onRevoke={handleRevoke} />;
}
