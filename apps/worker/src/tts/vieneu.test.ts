import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SettingsTts } from '@novelverse/shared';
import { JobError } from '../runner/handlers.js';
import { providersFromSettings, VieNeuProvider } from './vieneu.js';

describe('VieNeuProvider & providersFromSettings (T2.1)', () => {
  let server: http.Server;
  let baseUrl = '';
  let healthStatus = 200;
  let synthDelayMs = 0;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === '/health') {
        res.statusCode = healthStatus;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify(
            healthStatus === 200
              ? { ok: true, cuda: true, models: ['gpu', 'cpu'], modelVersion: 'v3turbo-test' }
              : { ok: false },
          ),
        );
        return;
      }
      if (req.url === '/synthesize') {
        setTimeout(() => {
          if (res.destroyed) return;
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/wav');
          res.end(Buffer.from('RIFFtest'));
        }, synthDelayMs);
        return;
      }
      res.statusCode = 404;
      res.end();
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  it('returns ok:false when sidecar health responds 503', async () => {
    healthStatus = 503;
    const provider = new VieNeuProvider('gpu', baseUrl);
    const h = await provider.health();
    expect(h.ok).toBe(false);

    healthStatus = 200;
    const ok = await provider.health();
    expect(ok.ok).toBe(true);
    expect(provider.modelVersion).toBe('v3turbo-test');
  });

  it('throws TRANSIENT when synthesize times out', async () => {
    synthDelayMs = 200;
    const provider = new VieNeuProvider('cpu', baseUrl, { timeoutMs: 40 });
    await expect(
      provider.synthesize({ text: 'Xin chào', voiceId: 'default' }, new AbortController().signal),
    ).rejects.toMatchObject({ name: 'JobError', code: 'TRANSIENT' } satisfies Partial<JobError>);
    synthDelayMs = 0;
  });

  it('omits vieneu-gpu when gpuOnlyWhenCharging is true and laptop is on battery', async () => {
    const settings: SettingsTts = {
      providerChain: ['vieneu-gpu', 'vieneu-cpu'],
      voiceProfileId: 'vp1',
      voiceId: 'default',
      prefetchOwner: 30,
      prefetchReader: 10,
      bundleSize: 4,
      readerDailyTtsQuota: 30,
      gpuOnlyWhenCharging: true,
    };

    const batteryProviders = await providersFromSettings(settings, {
      isCharging: async () => false,
      baseUrl,
    });
    expect(batteryProviders.map((p) => p.id)).toEqual(['vieneu-cpu']);

    const acProviders = await providersFromSettings(settings, {
      isCharging: async () => true,
      baseUrl,
    });
    expect(acProviders.map((p) => p.id)).toEqual(['vieneu-gpu', 'vieneu-cpu']);
  });
});
