interface LoginPageProps {
  onSignIn: () => void;
  userAgent?: string;
}

function isIosDevice(ua: string): boolean {
  return /iPhone|iPad|iPod/i.test(ua);
}

export function LoginPage({ onSignIn, userAgent }: LoginPageProps) {
  const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const ios = isIosDevice(ua);

  return (
    <main className="nv-main">
      <section className="nv-card nv-center-box">
        <h1 style={{ marginTop: 0 }}>NovelVerse</h1>
        <p style={{ color: 'var(--nv-ink-muted)' }}>
          Thư viện đọc và nghe truyện riêng tư theo lời mời.
        </p>
        {ios && (
          <p className="nv-notice nv-notice-warn">
            Trên iPhone, hãy mở và nghe trong <strong>tab Safari</strong> để phát nền ổn định nhất.
          </p>
        )}
        <button type="button" className="nv-btn nv-btn-primary" onClick={onSignIn}>
          Đăng nhập bằng Google
        </button>
      </section>
    </main>
  );
}
