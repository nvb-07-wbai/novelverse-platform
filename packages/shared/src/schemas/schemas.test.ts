import { describe, expect, it } from 'vitest';
import { MemberSchema, SettingsTtsSchema, StorySchema, StudioChapterSchema, ViolationSchema } from '../index.js';

describe('shared schemas (T1.1)', () => {
  it('rejects vip visibility on StorySchema (D-02)', () => {
    const res = StorySchema.safeParse({
      id: 's1',
      title: 'Test',
      author: 'Author',
      description: 'Desc',
      status: 'ongoing',
      origin: 'uploaded',
      visibility: 'vip',
      language: 'vi',
      sourceLanguage: 'vi',
      sources: [],
      tags: [],
      chapterCount: 0,
      audioReadyCount: 0,
      createdAt: '2026-11-27T00:00:00.000Z',
      updatedAt: '2026-11-27T00:00:00.000Z',
    });
    expect(res.success).toBe(false);
  });

  it('normalizes member email to lowercase and validates role', () => {
    const res = MemberSchema.parse({
      email: 'Owner@Example.COM',
      role: 'owner',
      status: 'active',
      driveShared: true,
      invitedAt: '2026-11-27T00:00:00.000Z',
    });
    expect(res.email).toBe('owner@example.com');
  });

  it('parses settings/tts defaults cleanly', () => {
    const tts = SettingsTtsSchema.parse({
      providerChain: ['vieneu-gpu', 'vieneu-cpu'],
      voiceProfileId: 'vp1',
      voiceId: 'default',
      prefetchOwner: 30,
      prefetchReader: 10,
      bundleSize: 4,
      readerDailyTtsQuota: 30,
      gpuOnlyWhenCharging: true,
    });
    expect(tts.bundleSize).toBe(4);
  });

  it('handles omitted and null pendingRewrite / pendingCanonPatch cleanly (N-1)', () => {
    const baseChapter = {
      no: 1,
      arcId: 'arc-01',
      title: 'C1',
      updatedAt: '2026-11-28T00:00:00.000Z',
    };
    expect(StudioChapterSchema.parse(baseChapter).pendingRewrite).toBeUndefined();
    expect(StudioChapterSchema.parse({ ...baseChapter, pendingRewrite: null }).pendingRewrite).toBeNull();
    expect(
      StudioChapterSchema.parse({
        ...baseChapter,
        pendingRewrite: {
          text: 'Bản sửa',
          rationale: 'Khớp canon',
          violationIds: ['v1'],
          createdAt: '2026-11-28T00:00:00.000Z',
        },
      }).pendingRewrite?.text,
    ).toBe('Bản sửa');

    const baseViolation = {
      id: 'v1',
      chapterNo: 1,
      severity: 'critical' as const,
      ruleTitle: 'Cấm hồi sinh',
      explanation: 'Sai luật',
      suggestion: 'Sửa lại',
      createdAt: '2026-11-28T00:00:00.000Z',
    };
    expect(ViolationSchema.parse(baseViolation).pendingCanonPatch).toBeUndefined();
    expect(ViolationSchema.parse({ ...baseViolation, pendingCanonPatch: null }).pendingCanonPatch).toBeNull();
    expect(
      ViolationSchema.parse({
        ...baseViolation,
        pendingCanonPatch: {
          entryId: 'e1',
          isNew: false,
          kind: 'hard_rule',
          title: 'Cấm hồi sinh',
          body: 'Ngoại lệ',
          createdAt: '2026-11-28T00:00:00.000Z',
        },
      }).pendingCanonPatch?.entryId,
    ).toBe('e1');
  });
});
