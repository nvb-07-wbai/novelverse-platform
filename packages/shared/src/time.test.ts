import { describe, expect, it } from 'vitest';
import { saigonDate } from './time.js';

describe('shared time', () => {
  it('computes YYYY-MM-DD in Asia/Saigon timezone', () => {
    expect(saigonDate(new Date('2026-11-27T17:01:00Z'))).toBe('2026-11-28');
    expect(saigonDate(new Date('2026-11-27T16:59:00Z'))).toBe('2026-11-27');
  });
});
