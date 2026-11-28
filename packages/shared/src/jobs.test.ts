import { describe, expect, it } from 'vitest';
import { isPermanent, PayloadSchemas, RETRY_BACKOFF_MIN } from './jobs.js';

describe('shared jobs', () => {
  it('validates tts payload and rejects missing chapterNo', () => {
    expect(PayloadSchemas.tts.safeParse({ storyId: 's1', chapterNo: 5 }).success).toBe(true);
    expect(PayloadSchemas.tts.safeParse({ storyId: 's1' }).success).toBe(false);
  });

  it('validates permanent error codes and backoff policy', () => {
    expect(RETRY_BACKOFF_MIN).toEqual([1, 5, 30]);
    expect(isPermanent('SOURCE_BLOCKED')).toBe(true);
    expect(isPermanent('QUOTA_READER_TTS')).toBe(true);
    expect(isPermanent('TRANSIENT')).toBe(false);
    expect(isPermanent('QUOTA_GEMINI')).toBe(false);
  });
});
