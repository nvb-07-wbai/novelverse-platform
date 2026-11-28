import type { SettingsTts } from '@novelverse/shared';
import { JobError } from '../runner/handlers.js';
import { isCharging as defaultIsCharging } from './charging.js';
import type { TtsProvider, TtsProviderId } from './provider.js';

export class VieNeuProvider implements TtsProvider {
  readonly id: TtsProviderId;
  modelVersion = 'vieneu-v3turbo-3.8.5';
  private readonly mode: 'gpu' | 'cpu';
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(
    mode: 'gpu' | 'cpu',
    baseUrl = process.env.TTS_SIDECAR_URL ?? 'http://127.0.0.1:8765',
    opts: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
  ) {
    this.mode = mode;
    this.id = mode === 'gpu' ? 'vieneu-gpu' : 'vieneu-cpu';
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.timeoutMs = opts.timeoutMs ?? 60_000;
  }

  async health(): Promise<{ ok: boolean; reason?: string }> {
    try {
      const res = await this.fetchImpl(`${this.baseUrl}/health`, {
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
      const data = (await res.json()) as {
        ok?: boolean;
        models?: string[];
        modelVersion?: string;
      };
      if (data.modelVersion) this.modelVersion = data.modelVersion;
      if (!data.ok) return { ok: false, reason: 'sidecar reported ok=false' };
      if (data.models && !data.models.includes(this.mode)) {
        return { ok: false, reason: `mode ${this.mode} unavailable` };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : 'sidecar unreachable' };
    }
  }

  async synthesize(input: { text: string; voiceId: string }, signal: AbortSignal): Promise<Buffer> {
    const combined = AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]);
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/synthesize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: input.text, voiceId: input.voiceId, mode: this.mode }),
        signal: combined,
      });
    } catch (err) {
      throw new JobError(
        'TRANSIENT',
        err instanceof Error ? err.message : 'TTS sidecar request failed',
      );
    }

    if (res.status === 400) {
      throw new JobError('INVALID_PAYLOAD', `TTS sidecar rejected text (${res.status})`);
    }
    if (!res.ok) {
      throw new JobError('TRANSIENT', `TTS sidecar error HTTP ${res.status}`);
    }
    return Buffer.from(await res.arrayBuffer());
  }
}

export async function providersFromSettings(
  settings: SettingsTts,
  opts: { isCharging?: () => Promise<boolean>; baseUrl?: string } = {},
): Promise<TtsProvider[]> {
  const charging = settings.gpuOnlyWhenCharging
    ? await (opts.isCharging ?? defaultIsCharging)()
    : true;

  const list: TtsProvider[] = [];
  for (const id of settings.providerChain) {
    if (id === 'vieneu-gpu' && !charging) continue;
    list.push(new VieNeuProvider(id === 'vieneu-gpu' ? 'gpu' : 'cpu', opts.baseUrl));
  }
  return list;
}
