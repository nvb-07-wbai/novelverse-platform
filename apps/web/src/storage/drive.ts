export type DriveErrorCode = 'NOT_SHARED' | 'NETWORK';

export class DriveError extends Error {
  readonly code: DriveErrorCode;
  readonly status?: number;

  constructor(code: DriveErrorCode, message: string, status?: number) {
    super(message);
    this.name = 'DriveError';
    this.code = code;
    this.status = status;
  }
}

export interface TokenResult {
  accessToken: string;
  expiresInSec: number;
}

export interface DriveDeps {
  fetchImpl?: typeof fetch;
  requestToken?: () => Promise<TokenResult>;
  now?: () => number;
}

const REFRESH_BUFFER_MS = 5 * 60 * 1000;
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.readonly';

let cachedToken: { value: string; expiresAtMs: number } | null = null;
let defaultTokenRequester: (() => Promise<TokenResult>) | null = null;

export function configureDriveTokenRequester(fn: () => Promise<TokenResult>): void {
  defaultTokenRequester = fn;
}

export function resetDriveTokenForTests(): void {
  cachedToken = null;
}

type GisApi = {
  accounts?: {
    oauth2?: {
      initTokenClient(cfg: {
        client_id: string;
        scope: string;
        callback: (resp: { access_token?: string; expires_in?: number; error?: string }) => void;
      }): { requestAccessToken(opts?: { prompt?: string }): void };
    };
  };
};

function getGisOAuth2() {
  return (globalThis as unknown as { google?: GisApi }).google?.accounts?.oauth2;
}

async function waitForGisSdk(timeoutMs = 5000): Promise<NonNullable<NonNullable<GisApi['accounts']>['oauth2']>> {
  const existing = getGisOAuth2();
  if (existing) return existing;

  if (typeof document !== 'undefined') {
    let script = document.querySelector<HTMLScriptElement>('script[src*="accounts.google.com/gsi/client"]');
    if (!script && import.meta.env.MODE !== 'test') {
      script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    if (script) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new DriveError('NETWORK', 'Google Identity Services SDK timed out.')), timeoutMs);
        const onLoad = () => {
          clearTimeout(timer);
          resolve();
        };
        const onErr = () => {
          clearTimeout(timer);
          reject(new DriveError('NETWORK', 'Google Identity Services SDK failed to load.'));
        };
        script.addEventListener('load', onLoad, { once: true });
        script.addEventListener('error', onErr, { once: true });
      });
    }
  }

  const oauth2 = getGisOAuth2();
  if (!oauth2) {
    throw new DriveError('NETWORK', 'Google Identity Services SDK is not loaded.');
  }
  return oauth2;
}

async function requestGisToken(promptMode: '' | 'consent' = ''): Promise<TokenResult> {
  if (defaultTokenRequester) return defaultTokenRequester();

  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  if (!clientId) {
    throw new DriveError('NETWORK', 'VITE_GOOGLE_CLIENT_ID is not configured.');
  }

  const oauth2 = await waitForGisSdk();

  const runPrompt = (prompt: '' | 'consent') =>
    new Promise<TokenResult>((resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: DRIVE_SCOPE,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(new DriveError('NETWORK', resp.error ?? 'Failed to obtain Drive access token.'));
            return;
          }
          resolve({ accessToken: resp.access_token, expiresInSec: resp.expires_in ?? 3600 });
        },
      });
      client.requestAccessToken({ prompt });
    });

  try {
    return await runPrompt(promptMode);
  } catch (err) {
    if (promptMode === '' && err instanceof Error && /consent_required|interaction_required|login_required/i.test(err.message)) {
      return runPrompt('consent');
    }
    throw err;
  }
}

export async function warmDriveToken(): Promise<void> {
  await getAccessToken().catch(() => undefined);
}

export async function getAccessToken(
  deps: Pick<DriveDeps, 'requestToken' | 'now'> = {},
  forceRefresh = false,
): Promise<string> {
  const nowMs = (deps.now ?? Date.now)();
  if (!forceRefresh && cachedToken && cachedToken.expiresAtMs - nowMs > REFRESH_BUFFER_MS) {
    return cachedToken.value;
  }

  const requester = deps.requestToken ?? requestGisToken;
  const result = await requester();
  cachedToken = {
    value: result.accessToken,
    expiresAtMs: nowMs + result.expiresInSec * 1000,
  };
  return cachedToken.value;
}

async function fetchMedia(driveFileId: string, deps: DriveDeps): Promise<Response> {
  const fetchFn = deps.fetchImpl ?? fetch;
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(driveFileId)}?alt=media`;

  let token = await getAccessToken(deps, false);
  let res: Response;
  try {
    res = await fetchFn(url, { headers: { Authorization: `Bearer ${token}` } });
  } catch (err) {
    throw new DriveError('NETWORK', err instanceof Error ? err.message : 'Drive network error');
  }

  if (res.status === 401) {
    token = await getAccessToken(deps, true);
    try {
      res = await fetchFn(url, { headers: { Authorization: `Bearer ${token}` } });
    } catch (err) {
      throw new DriveError('NETWORK', err instanceof Error ? err.message : 'Drive network error');
    }
  }

  if (res.status === 403 || res.status === 404) {
    throw new DriveError('NOT_SHARED', `Drive file ${driveFileId} is not accessible (${res.status}).`, res.status);
  }
  if (!res.ok) {
    throw new DriveError('NETWORK', `Drive returned HTTP ${res.status}.`, res.status);
  }
  return res;
}

export async function downloadText(driveFileId: string, deps: DriveDeps = {}): Promise<string> {
  const res = await fetchMedia(driveFileId, deps);
  return res.text();
}

export async function downloadBlob(
  driveFileId: string,
  mime: 'audio/mpeg' | 'image/webp' | 'image/jpeg',
  deps: DriveDeps = {},
): Promise<Blob> {
  const res = await fetchMedia(driveFileId, deps);
  const raw = await res.blob();
  return raw.type === mime ? raw : new Blob([raw], { type: mime });
}
