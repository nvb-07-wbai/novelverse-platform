import { describe, expect, it, vi } from 'vitest';
import { DriveError, downloadBlob, downloadText, resetDriveTokenForTests } from './drive.js';

describe('web storage/drive (S3)', () => {
  it('refreshes token and retries once on 401 without sending Range header', async () => {
    resetDriveTokenForTests();
    let tokenCalls = 0;
    const requestToken = vi.fn(async () => {
      tokenCalls += 1;
      return { accessToken: `tok-${tokenCalls}`, expiresInSec: 3600 };
    });

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('unauthorized', { status: 401 }))
      .mockResolvedValueOnce(new Response('Nội dung chương 1', { status: 200 }));

    const text = await downloadText('file-1', { fetchImpl, requestToken });

    expect(text).toBe('Nội dung chương 1');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(requestToken).toHaveBeenCalledTimes(2);

    const firstInit = fetchImpl.mock.calls[0]?.[1];
    const firstHeaders = new Headers(firstInit?.headers);
    expect(firstHeaders.has('Range')).toBe(false);
    expect(firstHeaders.get('Authorization')).toBe('Bearer tok-1');

    const secondHeaders = new Headers(fetchImpl.mock.calls[1]?.[1]?.headers);
    expect(secondHeaders.get('Authorization')).toBe('Bearer tok-2');
  });

  it('throws DriveError NOT_SHARED on 403 and 404', async () => {
    resetDriveTokenForTests();
    const requestToken = vi.fn(async () => ({ accessToken: 'tok-1', expiresInSec: 3600 }));
    const fetch403 = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('forbidden', { status: 403 }));

    await expect(
      downloadBlob('file-2', 'audio/mpeg', { fetchImpl: fetch403, requestToken }),
    ).rejects.toMatchObject({ name: 'DriveError', code: 'NOT_SHARED' });

    const fetch404 = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('missing', { status: 404 }));
    await expect(
      downloadText('file-3', { fetchImpl: fetch404, requestToken }),
    ).rejects.toBeInstanceOf(DriveError);
  });

  it('proactively refreshes token expiring within 5 minutes before fetching (Review Focus 3)', async () => {
    resetDriveTokenForTests();
    let nowMs = 1_000_000;
    const now = () => nowMs;
    const requestToken = vi
      .fn()
      .mockResolvedValueOnce({ accessToken: 'tok-short', expiresInSec: 600 }) // valid 10 min
      .mockResolvedValueOnce({ accessToken: 'tok-fresh', expiresInSec: 3600 });

    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response('ok', { status: 200 }));

    await downloadText('file-a', { fetchImpl, requestToken, now });
    // Advance 6 minutes -> 4 minutes remaining (< 5 min threshold)
    nowMs += 6 * 60 * 1000;
    await downloadText('file-b', { fetchImpl, requestToken, now });

    expect(requestToken).toHaveBeenCalledTimes(2);
    const secondHeaders = new Headers(fetchImpl.mock.calls[1]?.[1]?.headers);
    expect(secondHeaders.get('Authorization')).toBe('Bearer tok-fresh');
  });

  it('throws DriveError when GIS SDK is missing and no token requester is configured (C-1)', async () => {
    resetDriveTokenForTests();
    await expect(downloadText('file-missing-gis')).rejects.toMatchObject({
      name: 'DriveError',
      code: 'NETWORK',
    });
  });
});
