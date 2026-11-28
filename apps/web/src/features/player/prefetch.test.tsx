import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Chapter } from '@novelverse/shared';
import { enqueuePrefetch, planPrefetch } from './prefetch.js';
import { WebSpeechControls } from './webSpeech.js';

afterEach(() => {
  cleanup();
});

function makeChapter(no: number, overrides: Partial<Chapter> = {}): Chapter {
  return {
    no,
    title: `Chương ${no}`,
    state: 'ok',
    translation: { status: 'none' },
    audio: { status: 'none' },
    updatedAt: '2026-11-27T00:00:00.000Z',
    ...overrides,
  };
}

describe('Prefetch & Web Speech fallback (T2.5)', () => {
  it('plans prefetch jobs skipping ready, locked, and raw_only chapters with distance priority (AC-05.5)', async () => {
    const chapters: Chapter[] = [
      makeChapter(1),
      makeChapter(2),
      makeChapter(3, { state: 'locked' }),
      makeChapter(4, { audio: { status: 'ready', audioKey: 'k4' } }),
      makeChapter(5, { state: 'raw_only' }),
      makeChapter(6),
      makeChapter(7),
      makeChapter(8),
      makeChapter(9),
      makeChapter(10),
      makeChapter(11),
      makeChapter(12),
    ];

    const jobs = planPrefetch({
      storyId: 's1',
      chapters,
      from: 1,
      n: 10,
      voiceProfileId: 'vp1',
    });

    // Chapters 1..11 (from=1, n=10 -> k..k+N = 1..11): skips 3 (locked), 4 (ready), 5 (raw_only) -> 8 jobs
    expect(jobs.map((j) => j.payload.chapterNo)).toEqual([1, 2, 6, 7, 8, 9, 10, 11]);
    expect(jobs[0]).toEqual({
      id: 'tts:s1:1:vp1',
      payload: { storyId: 's1', chapterNo: 1 },
      priority: 0,
    });
    expect(jobs[2]?.priority).toBe(5);

    const seen = new Set<string>();
    const enqueueFn = vi.fn(async (_type: 'tts', _p: unknown, opts?: { id?: string }) => {
      if (opts?.id && seen.has(opts.id)) return 'exists' as const;
      if (opts?.id) seen.add(opts.id);
      return 'created' as const;
    });

    const first = await enqueuePrefetch(jobs, enqueueFn);
    const second = await enqueuePrefetch(jobs, enqueueFn);
    expect(first.created).toBe(8);
    expect(second.created).toBe(0);
    expect(second.exists).toBe(8);
  });

  it('shows Web Speech button only when chapter has no ready audio, with background warning', () => {
    const { rerender } = render(<WebSpeechControls text="Xin chào" hasReadyAudio={true} />);
    expect(screen.queryByRole('button', { name: /Nghe bằng giọng máy/i })).not.toBeInTheDocument();

    rerender(<WebSpeechControls text="Xin chào" hasReadyAudio={false} />);
    expect(screen.getByRole('button', { name: /Nghe bằng giọng máy/i })).toBeInTheDocument();
    expect(screen.getByText(/không phát nền/i)).toBeInTheDocument();
  });
});
