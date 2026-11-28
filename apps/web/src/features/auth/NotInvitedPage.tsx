interface NotInvitedPageProps {
  email: string;
  onBackToLogin: () => void;
}

export function NotInvitedPage({ email, onBackToLogin }: NotInvitedPageProps) {
  return (
    <main className="nv-main">
      <section className="nv-card nv-center-box">
        <h1 style={{ marginTop: 0 }}>Bạn chưa được mời</h1>
        <p>
          Tài khoản <strong>{email || 'này'}</strong> chưa có trong danh sách thành viên hoạt động của
          NovelVerse.
        </p>
        <button type="button" className="nv-btn" onClick={onBackToLogin}>
          Thử tài khoản khác
        </button>
      </section>
    </main>
  );
}
