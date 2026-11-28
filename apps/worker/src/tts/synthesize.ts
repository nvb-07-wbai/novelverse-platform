import fs from 'node:fs';
import path from 'node:path';
import { splitSentences } from '@novelverse/shared';
import { JobError } from '../runner/handlers.js';
import type { TtsProvider, TtsProviderId } from './provider.js';

export interface SynthesizeChapterInput {
  text: string;
  voiceId: string;
  providers: TtsProvider[];
  tmpDir: string;
  done: number[];
  checkpointProviderId?: TtsProviderId;
  onCheckpoint(done: number[], providerId: TtsProviderId): Promise<void>;
  signal: AbortSignal;
  maxChunkChars?: number;
  retryDelaysMs?: number[];
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_RETRY_DELAYS = [2000, 4000, 8000];

export async function synthesizeChapter(
  input: SynthesizeChapterInput,
): Promise<{ wavPaths: string[]; providerId: TtsProviderId; modelVersion: string }> {
  if (input.providers.length === 0) {
    throw new JobError('TTS_UNAVAILABLE', 'No TTS providers available');
  }
  fs.mkdirSync(input.tmpDir, { recursive: true });

  const chunks = splitSentences(input.text, input.maxChunkChars ?? 300);
  if (chunks.length === 0) {
    throw new JobError('INVALID_PAYLOAD', 'Chapter text has no synthesizable sentences');
  }

  const doneSet = new Set(input.done);
  const delays = input.retryDelaysMs ?? DEFAULT_RETRY_DELAYS;
  const sleepFn = input.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  let providerIdx = 0;
  let activeProvider = input.providers[providerIdx]!;
  let newlyDone = 0;

  if (doneSet.size > 0 && input.checkpointProviderId !== activeProvider.id) {
    // Discard chunks synthesized by a different or unrecorded provider to keep chapter voice consistent (N-5)
    for (const idx of doneSet) {
      fs.rmSync(path.join(input.tmpDir, `${idx}.wav`), { force: true });
    }
    doneSet.clear();
    await input.onCheckpoint([], activeProvider.id);
  }

  for (let i = 0; i < chunks.length; i += 1) {
    if (input.signal.aborted) {
      throw new JobError('TRANSIENT', 'Synthesis aborted');
    }
    const wavPath = path.join(input.tmpDir, `${i}.wav`);
    if (doneSet.has(i) && fs.existsSync(wavPath)) {
      continue;
    }

    const wav = await synthesizeChunkWithFailover(
      chunks[i]!,
      input.voiceId,
      input.providers,
      providerIdx,
      delays,
      sleepFn,
      input.signal,
    );
    if (wav.providerIdx !== providerIdx && i > 0) {
      // Avoid mixing voices from two providers within one chapter; discard earlier WAVs and re-synthesize
      for (const idx of doneSet) {
        if (idx !== i) {
          fs.rmSync(path.join(input.tmpDir, `${idx}.wav`), { force: true });
        }
      }
      providerIdx = wav.providerIdx;
      activeProvider = input.providers[providerIdx]!;
      doneSet.clear();
      fs.writeFileSync(wavPath, wav.buffer);
      doneSet.add(i);
      await input.onCheckpoint([i], activeProvider.id);
      i = -1;
      continue;
    }
    providerIdx = wav.providerIdx;
    activeProvider = input.providers[providerIdx]!;

    fs.writeFileSync(wavPath, wav.buffer);
    doneSet.add(i);
    newlyDone += 1;
    if (newlyDone % 10 === 0) {
      await input.onCheckpoint(Array.from(doneSet).sort((a, b) => a - b), activeProvider.id);
    }
  }

  await input.onCheckpoint(Array.from(doneSet).sort((a, b) => a - b), activeProvider.id);
  const wavPaths = chunks.map((_, i) => path.join(input.tmpDir, `${i}.wav`));
  return {
    wavPaths,
    providerId: activeProvider.id,
    modelVersion: activeProvider.modelVersion,
  };
}

async function synthesizeChunkWithFailover(
  text: string,
  voiceId: string,
  providers: TtsProvider[],
  startIdx: number,
  delays: number[],
  sleepFn: (ms: number) => Promise<void>,
  signal: AbortSignal,
): Promise<{ buffer: Buffer; providerIdx: number }> {
  for (let pIdx = startIdx; pIdx < providers.length; pIdx += 1) {
    const provider = providers[pIdx]!;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const buffer = await provider.synthesize({ text, voiceId }, signal);
        return { buffer, providerIdx: pIdx };
      } catch (err) {
        if (err instanceof JobError && err.code === 'INVALID_PAYLOAD') throw err;
        if (attempt < 2) {
          await sleepFn(delays[attempt] ?? 2000);
        }
      }
    }
  }
  throw new JobError('TTS_UNAVAILABLE', 'All TTS providers failed for chunk');
}
