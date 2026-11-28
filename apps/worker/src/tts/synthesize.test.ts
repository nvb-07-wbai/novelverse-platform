import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { JobError } from '../runner/handlers.js';
import { encodeMp3 } from './encode.js';
import type { TtsProvider } from './provider.js';
import { synthesizeChapter } from './synthesize.js';

function makeSilentWav(durationSec = 1, sampleRate = 24000): Buffer {
  const numSamples = Math.floor(durationSec * sampleRate);
  const dataBytes = numSamples * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 6000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

describe('TTS synthesize & encodeMp3 (T2.2)', () => {
  it('retries failed chunks up to 3 times and succeeds', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tts-retry-'));
    let calls = 0;
    const provider: TtsProvider = {
      id: 'vieneu-gpu',
      modelVersion: 'v1',
      health: async () => ({ ok: true }),
      synthesize: async () => {
        calls += 1;
        if (calls <= 2) throw new JobError('TRANSIENT', 'glitch');
        return makeSilentWav(0.5);
      },
    };

    const res = await synthesizeChapter({
      text: 'Một câu ngắn gọn.',
      voiceId: 'default',
      providers: [provider],
      tmpDir,
      done: [],
      onCheckpoint: async () => undefined,
      signal: new AbortController().signal,
      retryDelaysMs: [1, 1, 1],
    });

    expect(calls).toBe(3);
    expect(res.wavPaths).toHaveLength(1);
    expect(res.providerId).toBe('vieneu-gpu');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('fails over to vieneu-cpu when vieneu-gpu fails persistently (AC-05.3)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tts-failover-'));
    const gpu: TtsProvider = {
      id: 'vieneu-gpu',
      modelVersion: 'gpu-1',
      health: async () => ({ ok: true }),
      synthesize: async () => {
        throw new JobError('TRANSIENT', 'gpu crashed');
      },
    };
    const cpu: TtsProvider = {
      id: 'vieneu-cpu',
      modelVersion: 'cpu-1',
      health: async () => ({ ok: true }),
      synthesize: async () => makeSilentWav(0.5),
    };

    const res = await synthesizeChapter({
      text: 'Đoạn một. Đoạn hai.',
      voiceId: 'default',
      providers: [gpu, cpu],
      tmpDir,
      done: [],
      onCheckpoint: async () => undefined,
      signal: new AbortController().signal,
      retryDelaysMs: [1, 1, 1],
    });

    expect(res.providerId).toBe('vieneu-cpu');
    expect(res.modelVersion).toBe('cpu-1');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('re-synthesizes earlier chunks cleanly on mid-chapter provider failover (m-6)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tts-uniform-'));
    let gpuCalls = 0;
    const cpuTexts: string[] = [];
    const gpu: TtsProvider = {
      id: 'vieneu-gpu',
      modelVersion: 'gpu-1',
      health: async () => ({ ok: true }),
      synthesize: async () => {
        gpuCalls += 1;
        if (gpuCalls === 1) return makeSilentWav(0.2);
        throw new JobError('TRANSIENT', 'gpu died mid-chapter');
      },
    };
    const cpu: TtsProvider = {
      id: 'vieneu-cpu',
      modelVersion: 'cpu-1',
      health: async () => ({ ok: true }),
      synthesize: async ({ text }) => {
        cpuTexts.push(text);
        return makeSilentWav(0.2);
      },
    };

    const res = await synthesizeChapter({
      text: 'Đoạn một rất dài để tách thành câu riêng. Đoạn hai cũng dài không kém gì câu đầu.',
      voiceId: 'default',
      providers: [gpu, cpu],
      tmpDir,
      done: [],
      maxChunkChars: 45,
      onCheckpoint: async () => undefined,
      signal: new AbortController().signal,
      retryDelaysMs: [1, 1, 1],
    });
    expect(res.providerId).toBe('vieneu-cpu');
    expect(cpuTexts).toHaveLength(2);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('resumes from checkpoint doneChunks without re-synthesizing completed chunks (AC-05.4)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tts-ckpt-'));
    for (let i = 0; i < 5; i += 1) {
      fs.writeFileSync(path.join(tmpDir, `${i}.wav`), makeSilentWav(0.2));
    }
    const synthSpy = vi.fn(async () => makeSilentWav(0.2));
    const provider: TtsProvider = {
      id: 'vieneu-gpu',
      modelVersion: 'v1',
      health: async () => ({ ok: true }),
      synthesize: synthSpy,
    };

    const sentences = Array.from({ length: 7 }, (_, i) => `Câu số ${i + 1} rất dài để tách riêng biệt.`).join(' ');
    const onCheckpoint = vi.fn(async () => undefined);
    const res = await synthesizeChapter({
      text: sentences,
      voiceId: 'default',
      providers: [provider],
      tmpDir,
      done: [0, 1, 2, 3, 4],
      checkpointProviderId: 'vieneu-gpu',
      maxChunkChars: 45,
      onCheckpoint,
      signal: new AbortController().signal,
      retryDelaysMs: [1, 1, 1],
    });

    expect(res.wavPaths.length).toBeGreaterThan(5);
    expect(synthSpy).toHaveBeenCalledTimes(res.wavPaths.length - 5);
    expect(onCheckpoint).toHaveBeenLastCalledWith(expect.any(Array), 'vieneu-gpu');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('discards incompatible checkpoint chunks when switching providers across retries (N-5)', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tts-switch-'));
    fs.writeFileSync(path.join(tmpDir, '0.wav'), makeSilentWav(0.2));
    fs.writeFileSync(path.join(tmpDir, '1.wav'), makeSilentWav(0.2));

    const cpuSynth = vi.fn(async () => makeSilentWav(0.3));
    const cpu: TtsProvider = {
      id: 'vieneu-cpu',
      modelVersion: 'cpu-1',
      health: async () => ({ ok: true }),
      synthesize: cpuSynth,
    };
    const checkpoints: Array<{ done: number[]; providerId: string }> = [];

    const res = await synthesizeChapter({
      text: 'Câu một khá dài để tách riêng biệt. Câu hai cũng khá dài để tách riêng.',
      voiceId: 'default',
      providers: [cpu],
      tmpDir,
      done: [0, 1],
      checkpointProviderId: 'vieneu-gpu',
      maxChunkChars: 45,
      onCheckpoint: async (done, providerId) => {
        checkpoints.push({ done: [...done], providerId });
      },
      signal: new AbortController().signal,
      retryDelaysMs: [1, 1, 1],
    });

    expect(cpuSynth).toHaveBeenCalledTimes(2);
    expect(res.providerId).toBe('vieneu-cpu');
    expect(checkpoints[0]).toEqual({ done: [], providerId: 'vieneu-cpu' });
    expect(checkpoints.at(-1)).toEqual({ done: [0, 1], providerId: 'vieneu-cpu' });
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('encodes MP3 CBR 64k mono 24kHz with NO ID3 tag and accurate duration', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-tts-mp3-'));
    const w1 = path.join(tmpDir, '0.wav');
    const w2 = path.join(tmpDir, '1.wav');
    fs.writeFileSync(w1, makeSilentWav(1.0));
    fs.writeFileSync(w2, makeSilentWav(1.0));

    const outMp3 = path.join(tmpDir, 'out.mp3');
    const result = await encodeMp3([w1, w2], outMp3);
    const bytes = fs.readFileSync(outMp3);

    expect(bytes.subarray(0, 3).toString('ascii')).not.toBe('ID3');
    expect(result.bytes).toBe(bytes.byteLength);
    expect(Math.abs(result.durationSec - 2.0)).toBeLessThanOrEqual(0.15);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });
});
