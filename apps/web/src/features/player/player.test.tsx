import '@testing-library/jest-dom/vitest';
import { describe, expect, it, vi } from 'vitest';
import { putAudioWithLruFallback } from '../../storage/cache.js';
import { buildBundle, chapterAt } from './bundle.js';
import { PlayerController } from './PlayerController.js';

describe('Web Player & Bundle (T2.4)', () => {
  it('resolves chapterAt at exact boundaries (0, part2 start, total)', () => {
    const b1 = new Blob(['aaa'], { type: 'audio/mpeg' });
    const b2 = new Blob(['bbb'], { type: 'audio/mpeg' });
    const { parts } = buildBundle([
      { chapterNo: 1, blob: b1, durationSec: 10 },
      { chapterNo: 2, blob: b2, durationSec: 15 },
    ]);

    expect(chapterAt(parts, 0)?.chapterNo).toBe(1);
    expect(chapterAt(parts, 9.99)?.chapterNo).toBe(1);
    expect(chapterAt(parts, 10)?.chapterNo).toBe(2);
    expect(chapterAt(parts, 25)?.chapterNo).toBe(2);
  });

  it('jumps to next chapter startSec on next() and sets missing-audio Media Session notice (AC-04.3, AC-04.4)', async () => {
    const audioEl = {
      src: '',
      currentTime: 2,
      playbackRate: 1,
      paused: false,
      play: vi.fn(async () => undefined),
      pause: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const mediaMetaUpdates: string[] = [];

    const controller = new PlayerController({
      audioEl: audioEl as unknown as HTMLAudioElement,
      createObjectUrl: () => 'blob:mock-1',
      revokeObjectUrl: vi.fn(),
      setMediaSessionMeta: (title) => mediaMetaUpdates.push(title),
      saveProgress: vi.fn(async () => undefined),
      fetchChapterBlob: async (no) =>
        no <= 2 ? { blob: new Blob(['x'], { type: 'audio/mpeg' }), durationSec: 10 } : null,
    });

    await controller.loadAndPlay({
      storyId: 's1',
      storyTitle: 'Truyện 1',
      startChapterNo: 1,
      bundleSize: 4,
      atSec: 0,
    });

    controller.next();
    expect(audioEl.currentTime).toBe(10);

    // Simulate reaching end of bundle where chapter 3 has no audio
    controller.handleEnded();
    expect(mediaMetaUpdates.at(-1)).toBe('Chưa có audio – chương 3');
  });

  it('saves progress every 30 seconds and on chapter boundary transition', async () => {
    const audioEl = {
      src: '',
      currentTime: 0,
      playbackRate: 1,
      paused: false,
      play: vi.fn(async () => undefined),
      pause: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const saveProgress = vi.fn(async () => undefined);
    const controller = new PlayerController({
      audioEl: audioEl as unknown as HTMLAudioElement,
      createObjectUrl: () => 'blob:mock-2',
      revokeObjectUrl: vi.fn(),
      setMediaSessionMeta: vi.fn(),
      saveProgress,
      fetchChapterBlob: async (no) =>
        no <= 2 ? { blob: new Blob(['x'], { type: 'audio/mpeg' }), durationSec: 45 } : null,
    });

    await controller.loadAndPlay({
      storyId: 's1',
      storyTitle: 'Truyện 1',
      startChapterNo: 1,
      bundleSize: 4,
    });

    audioEl.currentTime = 10;
    controller.handleTimeUpdate(10_000);
    expect(saveProgress).not.toHaveBeenCalled();

    audioEl.currentTime = 32;
    controller.handleTimeUpdate(35_000);
    expect(saveProgress).toHaveBeenCalledWith(1, 32);

    // Cross boundary into chapter 2 (starts at 45s)
    audioEl.currentTime = 47;
    controller.handleTimeUpdate(36_000);
    expect(saveProgress).toHaveBeenCalledWith(2, 2);
  });

  it('evicts unpinned LRU audio and retries when putAudio hits QuotaExceededError (AC-04.5, Review Focus 2)', async () => {
    const entries = new Map<string, { blob: Blob; pinned: boolean; lastUsedAt: number }>([
      ['old-unpinned', { blob: new Blob([new Uint8Array(100)]), pinned: false, lastUsedAt: 1 }],
      ['current-pinned', { blob: new Blob([new Uint8Array(100)]), pinned: true, lastUsedAt: 2 }],
    ]);

    let firstPut = true;
    await putAudioWithLruFallback('new-part', new Blob([new Uint8Array(50)]), true, {
      put: async (id, blob, pinned) => {
        if (firstPut) {
          firstPut = false;
          const err = new Error('Storage full');
          err.name = 'QuotaExceededError';
          throw err;
        }
        entries.set(id, { blob, pinned, lastUsedAt: 3 });
      },
      evictLru: async () => {
        for (const [k, v] of entries) {
          if (!v.pinned) entries.delete(k);
        }
      },
    });

    expect(entries.has('old-unpinned')).toBe(false);
    expect(entries.has('current-pinned')).toBe(true);
    expect(entries.has('new-part')).toBe(true);
  });

  it('rolls seamlessly to next bundle on ended, preserves atSec on loadedmetadata, and fires onChapterChange (M-6, M-7, M-15)', async () => {
    const listeners = new Map<string, Set<() => void>>();
    const audioEl = {
      src: '',
      currentTime: 0,
      playbackRate: 1,
      paused: true,
      load: vi.fn(),
      play: vi.fn(async () => {
        audioEl.paused = false;
      }),
      pause: vi.fn(() => {
        audioEl.paused = true;
      }),
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        const set = listeners.get(ev) ?? new Set<() => void>();
        set.add(fn);
        listeners.set(ev, set);
      }),
      removeEventListener: vi.fn((ev: string, fn: () => void) => {
        listeners.get(ev)?.delete(fn);
      }),
    };

    const onChapterChange = vi.fn();
    const fetchChapterBlob = vi.fn(async (no: number) =>
      no <= 4 ? { blob: new Blob([`ch-${no}`], { type: 'audio/mpeg' }), durationSec: 30 } : null,
    );

    const controller = new PlayerController({
      audioEl: audioEl as unknown as HTMLAudioElement,
      fetchChapterBlob,
      saveProgress: vi.fn(async () => undefined),
      onChapterChange,
      createObjectUrl: () => 'blob:mock',
      revokeObjectUrl: () => undefined,
    });

    controller.unlockPlaybackGesture();
    expect(audioEl.load).toHaveBeenCalledTimes(1);

    await controller.loadAndPlay({
      storyId: 's1',
      storyTitle: 'Truyện A',
      startChapterNo: 1,
      bundleSize: 1,
      atSec: 12,
    });
    expect(onChapterChange).toHaveBeenCalledWith(1);
    expect(audioEl.currentTime).toBe(12);

    // Simulate browser resetting currentTime before loadedmetadata
    audioEl.currentTime = 0;
    for (const fn of listeners.get('loadedmetadata') ?? []) fn();
    expect(audioEl.currentTime).toBe(12);

    // Advance into chapter 2 (starts at 30s), then finish bundle -> rolls to chapter 3..4
    audioEl.currentTime = 35;
    controller.handleTimeUpdate(100_000);
    expect(onChapterChange).toHaveBeenCalledWith(2);

    await controller.handleEnded();
    expect(controller.getSnapshot().chapterNo).toBe(3);
    expect(controller.getSnapshot().playing).toBe(true);
    expect(controller.getSnapshot().notice).toBeNull();
    expect(onChapterChange).toHaveBeenCalledWith(3);

    // Next bundle ends cleanly when chapter 5 does not exist
    audioEl.currentTime = 35;
    controller.handleTimeUpdate(200_000);
    await controller.handleEnded();
    expect(controller.getSnapshot().playing).toBe(false);
    expect(controller.getSnapshot().notice).toBe('Chưa có audio – chương 5');
  });

  it('ignores ended events triggered by silent WAV unlock audio (N-6)', async () => {
    const listeners = new Map<string, () => void>();
    const audioEl = {
      src: '',
      ended: false,
      currentTime: 0,
      playbackRate: 1,
      paused: true,
      load: vi.fn(),
      play: vi.fn(async () => {
        audioEl.paused = false;
      }),
      pause: vi.fn(() => {
        audioEl.paused = true;
      }),
      addEventListener: vi.fn((ev: string, fn: () => void) => {
        listeners.set(ev, fn);
      }),
      removeEventListener: vi.fn(),
    };
    const fetchChapterBlob = vi.fn(async (no: number) =>
      no <= 2 ? { blob: new Blob([`ch-${no}`], { type: 'audio/mpeg' }), durationSec: 30 } : null,
    );

    const controller = new PlayerController({
      audioEl: audioEl as unknown as HTMLAudioElement,
      fetchChapterBlob,
      saveProgress: vi.fn(async () => undefined),
      createObjectUrl: () => 'blob:real-audio',
      revokeObjectUrl: () => undefined,
    });

    controller.unlockPlaybackGesture();
    expect(audioEl.src).toContain('data:audio/wav;base64,');

    // Ended firing while still on silent WAV is ignored completely
    await controller.handleEnded();
    expect(fetchChapterBlob).not.toHaveBeenCalled();

    await controller.loadAndPlay({
      storyId: 's1',
      storyTitle: 'Truyện A',
      startChapterNo: 1,
      bundleSize: 0,
    });
    expect(audioEl.src).toBe('blob:real-audio');

    // Late queued ended from silent WAV while real audio has ended===false is ignored
    audioEl.ended = false;
    await controller.handleEnded();
    expect(controller.getSnapshot().chapterNo).toBe(1);
    expect(fetchChapterBlob).toHaveBeenCalledTimes(1);

    // Real ended===true rolls cleanly to chapter 2
    audioEl.ended = true;
    await controller.handleEnded();
    expect(controller.getSnapshot().chapterNo).toBe(2);
    expect(fetchChapterBlob).toHaveBeenCalledTimes(2);
  });
});
