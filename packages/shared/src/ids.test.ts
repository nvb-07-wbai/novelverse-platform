import { describe, expect, it } from 'vitest';
import { AUDIO_FORMAT_VERSION, audioKey, jobId, sha256Hex, slugify } from './ids.js';

describe('shared ids', () => {
  it('builds deterministic jobId from type and parts', () => {
    expect(jobId('tts', ['abc', 12, 'vp1'])).toBe('tts:abc:12:vp1');
    expect(jobId('rebuild_catalog', [])).toBe('rebuild_catalog');
  });

  it('computes sha256Hex deterministically', async () => {
    const h = await sha256Hex('hello');
    expect(h).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });

  it('computes stable audioKey that changes when voiceId changes', async () => {
    expect(AUDIO_FORMAT_VERSION).toBe('mp3-cbr64-mono-24k-v1');
    const a1 = await audioKey({
      textHash: 'hash1',
      providerId: 'vieneu-gpu',
      modelVersion: '0.5b-v1',
      voiceId: 'voice-a',
    });
    const a2 = await audioKey({
      textHash: 'hash1',
      providerId: 'vieneu-gpu',
      modelVersion: '0.5b-v1',
      voiceId: 'voice-a',
    });
    const b = await audioKey({
      textHash: 'hash1',
      providerId: 'vieneu-gpu',
      modelVersion: '0.5b-v1',
      voiceId: 'voice-b',
    });
    expect(a1).toBe(a2);
    expect(a1).not.toBe(b);
    expect(a1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('slugifies Vietnamese text cleanly', () => {
    expect(slugify('Đấu Phá Thương Khung — Chương 1!')).toBe('dau-pha-thuong-khung-chuong-1');
  });
});
