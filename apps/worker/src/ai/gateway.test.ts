import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { getAdminDb } from '../data/firestore.js';
import { generate, QuotaError, type GeminiCallFn } from './gateway.js';

async function clearAiDocs() {
  const db = getAdminDb();
  for (const col of ['aiCalls', 'aiUsageDaily', 'settings']) {
    const snap = await db.collection(col).get();
    for (const d of snap.docs) await d.ref.delete();
  }
}

describe('AI Gateway, Budget & Cost (T3.3)', () => {
  beforeEach(async () => {
    await clearAiDocs();
    await getAdminDb().doc('settings/ai').set({
      models: {
        translate: ['gemini-2.5-flash', 'gemini-2.5-pro'],
      },
      dailyTokenBudget: 10_000,
      featureBudgets: { translate: 10_000 },
      rpm: { 'gemini-2.5-flash': 60, 'gemini-2.5-pro': 60 },
      priceTable: {
        'gemini-2.5-flash': { inputPerM: 0.1, outputPerM: 0.4 },
        'gemini-2.5-pro': { inputPerM: 1.25, outputPerM: 5.0 },
      },
      freeTierWarning: true,
    });
  });

  afterAll(async () => {
    await clearAiDocs();
  });

  it('throws QuotaError without calling API when remaining daily budget is insufficient (AC-08.2)', async () => {
    await getAdminDb().doc('aiUsageDaily/2026-11-27').set({
      date: '2026-11-27',
      totalTokens: 9_000,
      totalCostUsd: 0,
      byModel: {},
      byFeature: {},
    });

    const client = vi.fn<GeminiCallFn>();
    await expect(
      generate(
        {
          feature: 'translate',
          jobId: 'j1',
          system: 'Translate',
          content: 'A'.repeat(15_000), // est ~5000 tokens > 1000 remaining
          maxOutputTokens: 1000,
        },
        {
          client,
          now: () => new Date('2026-11-27T10:00:00Z'), // 17:00 Saigon = 2026-11-27
        },
      ),
    ).rejects.toBeInstanceOf(QuotaError);
    expect(client).not.toHaveBeenCalled();
  });

  it('records 1 aiCalls doc and updates aiUsageDaily by Saigon date + computes cost (AC-08.3, Review Focus 5)', async () => {
    const client = vi.fn<GeminiCallFn>(async () => ({
      text: JSON.stringify({ ok: true }),
      inputTokens: 1000,
      outputTokens: 500,
    }));

    const Schema = z.object({ ok: z.boolean() });
    const res = await generate(
      {
        feature: 'translate',
        jobId: 'j-ok',
        system: 'Sys',
        content: 'Hello',
        schema: Schema,
        maxOutputTokens: 200,
      },
      {
        client,
        now: () => new Date('2026-11-27T17:01:00Z'), // 00:01 Saigon -> 2026-11-28
      },
    );

    expect(res.data).toEqual({ ok: true });
    // cost = 1000/1e6 * 0.1 + 500/1e6 * 0.4 = 0.0001 + 0.0002 = 0.0003
    expect(res.usage.costUsd).toBeCloseTo(0.0003, 6);

    const db = getAdminDb();
    const calls = await db.collection('aiCalls').get();
    expect(calls.size).toBe(1);
    const usage = (await db.doc('aiUsageDaily/2026-11-28').get()).data();
    expect(usage?.totalTokens).toBe(1500);
    expect(usage?.totalCostUsd).toBeCloseTo(0.0003, 6);
  });

  it('retries invalid JSON twice then throws MODEL_OUTPUT_INVALID, and falls back model on 429 (AC-08.4)', async () => {
    const badClient = vi.fn<GeminiCallFn>(async () => ({
      text: 'not-json',
      inputTokens: 10,
      outputTokens: 10,
    }));

    await expect(
      generate(
        {
          feature: 'translate',
          jobId: 'j-bad',
          system: 'Sys',
          content: 'Hi',
          schema: z.object({ a: z.number() }),
          maxOutputTokens: 50,
        },
        { client: badClient, now: () => new Date('2026-11-27T10:00:00Z') },
      ),
    ).rejects.toMatchObject({ code: 'MODEL_OUTPUT_INVALID' });
    expect(badClient).toHaveBeenCalledTimes(3);

    const fallbackClient = vi
      .fn<GeminiCallFn>()
      .mockRejectedValueOnce(Object.assign(new Error('rate limit'), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error('rate limit'), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error('rate limit'), { status: 429 }))
      .mockResolvedValueOnce({
        text: JSON.stringify({ a: 1 }),
        inputTokens: 20,
        outputTokens: 10,
      });

    const ok = await generate(
      {
        feature: 'translate',
        jobId: 'j-fb',
        system: 'Sys',
        content: 'Hi',
        schema: z.object({ a: z.number() }),
        maxOutputTokens: 50,
      },
      {
        client: fallbackClient,
        sleep: async () => undefined,
        now: () => new Date('2026-11-27T10:00:00Z'),
      },
    );
    expect(ok.data.a).toBe(1);
    expect(fallbackClient.mock.calls[3]?.[0]).toBe('gemini-2.5-pro');
  });

  it('includes thoughtsTokenCount in outputTokens (M-14)', async () => {
    const { extractOutputTokens } = await import('./gateway.js');
    expect(extractOutputTokens({ candidatesTokenCount: 120, thoughtsTokenCount: 380 })).toBe(500);
    expect(extractOutputTokens({ candidatesTokenCount: 100 })).toBe(100);
    expect(extractOutputTokens(undefined)).toBe(0);
  });
});
