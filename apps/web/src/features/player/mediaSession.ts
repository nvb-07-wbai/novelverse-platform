export function setMediaSessionMetadata(title: string, artist: string, album: string): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  if (typeof MediaMetadata === 'undefined') return;
  navigator.mediaSession.metadata = new MediaMetadata({ title, artist, album });
}

export function bindMediaSessionHandlers(handlers: {
  onPlay?: () => void;
  onPause?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
}): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  ms.setActionHandler('play', handlers.onPlay ?? null);
  ms.setActionHandler('pause', handlers.onPause ?? null);
  ms.setActionHandler('previoustrack', handlers.onPrev ?? null);
  ms.setActionHandler('nexttrack', handlers.onNext ?? null);
}
