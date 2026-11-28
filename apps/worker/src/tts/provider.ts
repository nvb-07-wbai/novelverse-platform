export type TtsProviderId = 'vieneu-gpu' | 'vieneu-cpu';

export interface TtsProvider {
  readonly id: TtsProviderId;
  readonly modelVersion: string;
  health(): Promise<{ ok: boolean; reason?: string }>;
  synthesize(input: { text: string; voiceId: string }, signal: AbortSignal): Promise<Buffer>;
}
