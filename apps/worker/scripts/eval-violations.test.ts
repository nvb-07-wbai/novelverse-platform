import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runViolationEval } from './eval-violations.js';

describe('eval-violations benchmark script (T4.8)', () => {
  it('evaluates all 5 violation fixtures and computes critical recall', async () => {
    const dir = path.resolve(process.cwd(), 'test-fixtures/violations');
    const mockGen = vi.fn(async (req: { jobId: string }) => {
      const no = Number(req.jobId.split('-').at(-1));
      const isClean = no === 4;
      return {
        data: {
          violations: isClean
            ? []
            : [
                {
                  severity: 'critical' as const,
                  rule_title: 'Hard rule breach',
                  quote: 'sample',
                  explanation: 'contradiction',
                  suggestion: 'fix',
                },
              ],
          outline_deviation: { deviates: false, affects_arc_ending: false, explanation: '' },
          summary: `ch-${no}`,
          ledger_diff: [],
        },
        usage: { model: 'gemini-2.5-flash', inputTokens: 1, outputTokens: 1, costUsd: 0, latencyMs: 1 },
      };
    });

    const summary = await runViolationEval(dir, mockGen as never);
    expect(summary.total).toBe(5);
    expect(summary.correct).toBe(5);
    expect(summary.criticalRecall).toBe(1);
  });
});
