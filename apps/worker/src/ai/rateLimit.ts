export class ModelRateLimiter {
  private readonly timestamps = new Map<string, number[]>();

  async acquire(
    model: string,
    rpm: number,
    now: () => number = Date.now,
    sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ): Promise<void> {
    if (rpm <= 0) return;
    const windowMs = 60_000;
    while (true) {
      const t = now();
      const hits = (this.timestamps.get(model) ?? []).filter((ts) => t - ts < windowMs);
      if (hits.length < rpm) {
        hits.push(t);
        this.timestamps.set(model, hits);
        return;
      }
      const oldest = hits[0]!;
      const waitMs = Math.max(50, oldest + windowMs - t);
      await sleep(waitMs);
    }
  }
}
