import { useState } from 'react';

export function speakWithBrowserVoice(text: string): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
  window.speechSynthesis.cancel();
  const utt = new SpeechSynthesisUtterance(text);
  utt.lang = 'vi-VN';
  window.speechSynthesis.speak(utt);
  return true;
}

export function stopBrowserVoice(): void {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export function WebSpeechControls({ text, hasReadyAudio }: { text: string; hasReadyAudio: boolean }) {
  const [speaking, setSpeaking] = useState(false);
  if (hasReadyAudio) return null;

  return (
    <div className="nv-notice nv-notice-warn" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
      <span>Giọng trình duyệt chỉ phát khi mở màn hình (không phát nền trên iPhone).</span>
      <button
        type="button"
        className="nv-btn"
        onClick={() => {
          if (speaking) {
            stopBrowserVoice();
            setSpeaking(false);
          } else {
            if (speakWithBrowserVoice(text)) setSpeaking(true);
          }
        }}
      >
        {speaking ? 'Dừng giọng máy' : 'Nghe bằng giọng máy'}
      </button>
    </div>
  );
}
