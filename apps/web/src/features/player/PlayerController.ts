import { buildBundle, chapterAt, type BundlePart } from './bundle.js';
import { bindMediaSessionHandlers, setMediaSessionMetadata } from './mediaSession.js';
import { SleepTimer, type SleepOption } from './sleepTimer.js';

export interface PlayerDeps {
  audioEl: HTMLAudioElement;
  fetchChapterBlob: (chapterNo: number) => Promise<{ blob: Blob; durationSec: number } | null>;
  saveProgress: (chapterNo: number, positionSec: number) => Promise<void>;
  onChapterChange?: (chapterNo: number) => void;
  setMediaSessionMeta?: (title: string, artist: string, album: string) => void;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
}

export interface PlayerSnapshot {
  storyId: string | null;
  storyTitle: string;
  chapterNo: number;
  playing: boolean;
  rate: number;
  currentSec: number;
  totalSec: number;
  sleep: SleepOption;
  notice: string | null;
}

export class PlayerController {
  private readonly deps: PlayerDeps;
  private readonly sleepTimer = new SleepTimer();
  private readonly listeners = new Set<() => void>();
  private parts: BundlePart[] = [];
  private objectUrl: string | null = null;
  private lastSavedAt = 0;
  private state: PlayerSnapshot = {
    storyId: null,
    storyTitle: '',
    chapterNo: 1,
    playing: false,
    rate: 1,
    currentSec: 0,
    totalSec: 0,
    sleep: null,
    notice: null,
  };

  constructor(deps: PlayerDeps) {
    this.deps = deps;
    deps.audioEl.addEventListener('timeupdate', () => this.handleTimeUpdate());
    deps.audioEl.addEventListener('pause', () => this.handlePause());
    deps.audioEl.addEventListener('ended', () => this.handleEnded());
    bindMediaSessionHandlers({
      onPlay: () => void this.resume(),
      onPause: () => this.pause(),
      onPrev: () => this.prev(),
      onNext: () => this.next(),
    });
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  getSnapshot(): PlayerSnapshot {
    return this.state;
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  private updateMeta(title: string): void {
    const fn = this.deps.setMediaSessionMeta ?? setMediaSessionMetadata;
    fn(title, this.state.storyTitle, 'NovelVerse');
  }

  private activeSession: { storyId: string; storyTitle: string; bundleSize: number } | null = null;
  private prefetchedItems = new Map<number, { blob: Blob; durationSec: number } | null>();
  private prefetchPromises = new Map<number, Promise<{ blob: Blob; durationSec: number } | null>>();
  private preloadedRangeStart: number | null = null;

  private static readonly SILENT_WAV_DATA_URI =
    'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

  /** Prime <audio> synchronously inside a click gesture before async chapter fetches (M-15). */
  unlockPlaybackGesture(): void {
    const audioEl = this.deps.audioEl;
    if (!audioEl.src && audioEl.paused !== false) {
      if (typeof audioEl.load === 'function') {
        audioEl.load();
      }
      if (typeof audioEl.play === 'function') {
        const silentWav = PlayerController.SILENT_WAV_DATA_URI;
        audioEl.src = silentWav;
        void Promise.resolve(audioEl.play())
          .then(() => {
            if (audioEl.src === silentWav && typeof audioEl.pause === 'function') {
              audioEl.pause();
            }
          })
          .catch(() => undefined);
      }
    }
  }

  private async fetchBufferedChapter(no: number): Promise<{ blob: Blob; durationSec: number } | null> {
    if (this.prefetchedItems.has(no)) {
      const cached = this.prefetchedItems.get(no) ?? null;
      this.prefetchedItems.delete(no);
      return cached;
    }
    const inflight = this.prefetchPromises.get(no);
    if (inflight) {
      const res = await inflight;
      this.prefetchedItems.delete(no);
      return res;
    }
    return this.deps.fetchChapterBlob(no);
  }

  private preloadRange(startNo: number, bundleSize: number): void {
    if (this.preloadedRangeStart === startNo) return;
    this.preloadedRangeStart = startNo;
    for (let offset = 0; offset <= bundleSize; offset += 1) {
      const no = startNo + offset;
      if (this.prefetchedItems.has(no) || this.prefetchPromises.has(no)) continue;
      const p = this.deps
        .fetchChapterBlob(no)
        .then((res) => {
          this.prefetchedItems.set(no, res);
          return res;
        })
        .catch(() => null)
        .finally(() => {
          this.prefetchPromises.delete(no);
        });
      this.prefetchPromises.set(no, p);
    }
  }

  async loadAndPlay(i: {
    storyId: string;
    storyTitle: string;
    startChapterNo: number;
    bundleSize: number;
    atSec?: number;
  }): Promise<void> {
    if (this.activeSession && this.activeSession.storyId !== i.storyId) {
      this.prefetchedItems.clear();
      this.prefetchPromises.clear();
    }
    this.activeSession = { storyId: i.storyId, storyTitle: i.storyTitle, bundleSize: i.bundleSize };
    this.preloadedRangeStart = null;

    const offsets = Array.from({ length: i.bundleSize + 1 }, (_, k) => k);
    const fetched = await Promise.all(
      offsets.map(async (offset) => {
        const no = i.startChapterNo + offset;
        const item = await this.fetchBufferedChapter(no);
        return item ? { chapterNo: no, ...item } : null;
      }),
    );
    const collected: { chapterNo: number; blob: Blob; durationSec: number }[] = [];
    for (const item of fetched) {
      if (!item) break;
      collected.push(item);
    }

    if (collected.length === 0) {
      const msg = `Chưa có audio – chương ${i.startChapterNo}`;
      this.state = { ...this.state, storyId: i.storyId, storyTitle: i.storyTitle, chapterNo: i.startChapterNo, playing: false, notice: msg };
      this.updateMeta(msg);
      this.emit();
      return;
    }

    const bundle = buildBundle(collected);
    this.parts = bundle.parts;
    if (this.objectUrl) {
      (this.deps.revokeObjectUrl ?? URL.revokeObjectURL)(this.objectUrl);
    }
    this.objectUrl = (this.deps.createObjectUrl ?? URL.createObjectURL)(bundle.blob);
    this.deps.audioEl.src = this.objectUrl;
    const startAtSec = i.atSec ?? 0;
    this.deps.audioEl.currentTime = startAtSec;
    if (startAtSec > 0 && typeof this.deps.audioEl.addEventListener === 'function') {
      const audioEl = this.deps.audioEl;
      const onLoadedMeta = () => {
        if (Math.abs(audioEl.currentTime - startAtSec) > 0.5) {
          audioEl.currentTime = startAtSec;
        }
        audioEl.removeEventListener('loadedmetadata', onLoadedMeta);
      };
      audioEl.addEventListener('loadedmetadata', onLoadedMeta);
    }
    this.deps.audioEl.playbackRate = this.state.rate;
    this.deps.onChapterChange?.(collected[0]?.chapterNo ?? i.startChapterNo);

    const totalSec = this.parts.reduce((sum, p) => sum + p.durationSec, 0);
    this.state = {
      ...this.state,
      storyId: i.storyId,
      storyTitle: i.storyTitle,
      chapterNo: i.startChapterNo,
      playing: true,
      currentSec: i.atSec ?? 0,
      totalSec,
      notice: null,
    };
    this.updateMeta(`Chương ${i.startChapterNo}`);
    this.emit();
    await this.deps.audioEl.play();
  }

  async resume(): Promise<void> {
    this.state = { ...this.state, playing: true };
    this.emit();
    await this.deps.audioEl.play();
  }

  pause(): void {
    this.deps.audioEl.pause();
    this.state = { ...this.state, playing: false };
    this.emit();
  }

  next(): void {
    const idx = this.parts.findIndex((p) => p.chapterNo === this.state.chapterNo);
    const target = idx >= 0 ? this.parts[idx + 1] : undefined;
    if (!target) return;
    this.deps.audioEl.currentTime = target.startSec;
    this.state = { ...this.state, chapterNo: target.chapterNo };
    this.updateMeta(`Chương ${target.chapterNo}`);
    this.emit();
  }

  prev(): void {
    const idx = this.parts.findIndex((p) => p.chapterNo === this.state.chapterNo);
    const target = idx > 0 ? this.parts[idx - 1] : this.parts[0];
    if (!target) return;
    this.deps.audioEl.currentTime = target.startSec;
    this.state = { ...this.state, chapterNo: target.chapterNo };
    this.updateMeta(`Chương ${target.chapterNo}`);
    this.emit();
  }

  setRate(rate: number): void {
    const clamped = Math.max(0.75, Math.min(2, rate));
    this.deps.audioEl.playbackRate = clamped;
    this.state = { ...this.state, rate: clamped };
    this.emit();
  }

  setSleep(option: SleepOption): void {
    this.sleepTimer.set(option, () => this.pause());
    this.state = { ...this.state, sleep: option };
    this.emit();
  }

  handleTimeUpdate(nowMs = Date.now()): void {
    const part = chapterAt(this.parts, this.deps.audioEl.currentTime);
    if (!part) return;
    const relSec = Math.max(0, this.deps.audioEl.currentTime - part.startSec);

    if (part.chapterNo !== this.state.chapterNo) {
      if (this.sleepTimer.onChapterBoundary(() => this.pause())) {
        return;
      }
      this.state = { ...this.state, chapterNo: part.chapterNo };
      this.updateMeta(`Chương ${part.chapterNo}`);
      this.lastSavedAt = nowMs;
      void this.deps.saveProgress(part.chapterNo, relSec);
      this.deps.onChapterChange?.(part.chapterNo);
      if (this.activeSession && part.chapterNo === this.parts.at(-1)?.chapterNo) {
        this.preloadRange(part.chapterNo + 1, this.activeSession.bundleSize);
      }
    } else if (nowMs - this.lastSavedAt >= 30_000) {
      this.lastSavedAt = nowMs;
      void this.deps.saveProgress(part.chapterNo, relSec);
    }
    this.state = { ...this.state, currentSec: this.deps.audioEl.currentTime };
    this.emit();
  }

  handlePause(): void {
    const part = chapterAt(this.parts, this.deps.audioEl.currentTime);
    if (part) {
      void this.deps.saveProgress(part.chapterNo, Math.max(0, this.deps.audioEl.currentTime - part.startSec));
    }
  }

  async handleEnded(): Promise<void> {
    if (this.deps.audioEl.src === PlayerController.SILENT_WAV_DATA_URI) {
      return;
    }
    if (typeof this.deps.audioEl.ended === 'boolean' && !this.deps.audioEl.ended) {
      return;
    }
    const lastNo = this.parts.at(-1)?.chapterNo ?? this.state.chapterNo;
    const nextNo = lastNo + 1;
    const preloadedKnownMissing = this.prefetchedItems.has(nextNo) && this.prefetchedItems.get(nextNo) === null;
    if (this.activeSession && !preloadedKnownMissing) {
      const preloadedHit = this.prefetchedItems.get(nextNo) ?? null;
      if (!preloadedHit) {
        const msg = `Chưa có audio – chương ${nextNo}`;
        this.state = { ...this.state, playing: false, notice: msg };
        this.updateMeta(msg);
        this.emit();
      }
      const nextFirst = preloadedHit ?? (await this.fetchBufferedChapter(nextNo));
      if (nextFirst) {
        this.prefetchedItems.set(nextNo, nextFirst);
        await this.loadAndPlay({ ...this.activeSession, startChapterNo: nextNo, atSec: 0 });
        return;
      }
    }
    const msg = `Chưa có audio – chương ${nextNo}`;
    this.state = { ...this.state, playing: false, notice: msg };
    this.updateMeta(msg);
    this.emit();
  }
}
