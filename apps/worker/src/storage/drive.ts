import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';
import { google, type drive_v3 } from 'googleapis';
import type { DriveFolder, SettingsApp } from '@novelverse/shared';

export interface DrivePermission {
  id: string;
  type: string;
  role: string;
  emailAddress?: string;
}

export interface DriveFileSummary {
  fileId: string;
  name: string;
  bytes: number;
  mimeType: string;
}

export interface DriveClient {
  uploadFile(
    folderId: string,
    name: string,
    body: Buffer,
    mime: string,
  ): Promise<{ fileId: string; bytes: number; sha256: string }>;
  moveFile(fileId: string, fromFolderId: string, toFolderId: string): Promise<void>;
  trashFile(fileId: string): Promise<void>;
  shareFolder(email: string, folderId?: string): Promise<void>;
  unshareFolder(email: string, folderId?: string): Promise<void>;
  listPermissions(folderId?: string): Promise<DrivePermission[]>;
  downloadFile(fileId: string): Promise<Buffer>;
  listFolderFiles(folderId: string): Promise<DriveFileSummary[]>;
  storageQuota(): Promise<{ limitBytes: number; usageBytes: number }>;
  ensureFolders(rootName?: string): Promise<SettingsApp['driveFolders']>;
}

export class DriveStorage implements DriveClient {
  constructor(
    private readonly drive: drive_v3.Drive,
    private readonly defaultLibraryFolderId = process.env.DRIVE_LIBRARY_FOLDER_ID ?? '',
  ) {}

  async uploadFile(
    folderId: string,
    name: string,
    body: Buffer,
    mime: string,
  ): Promise<{ fileId: string; bytes: number; sha256: string }> {
    const sha256 = crypto.createHash('sha256').update(body).digest('hex');
    const res = await this.drive.files.create({
      requestBody: { name, parents: [folderId] },
      media: { mimeType: mime, body: Readable.from(body) },
      fields: 'id, size',
    });
    const fileId = res.data.id;
    if (!fileId) throw new Error('Drive files.create returned no file id');
    return { fileId, bytes: body.byteLength, sha256 };
  }

  async moveFile(fileId: string, fromFolderId: string, toFolderId: string): Promise<void> {
    await this.drive.files.update({
      fileId,
      addParents: toFolderId,
      removeParents: fromFolderId,
      fields: 'id, parents',
    });
  }

  async trashFile(fileId: string): Promise<void> {
    await this.drive.files.update({ fileId, requestBody: { trashed: true } });
  }

  async shareFolder(email: string, folderId = this.defaultLibraryFolderId): Promise<void> {
    if (!folderId) throw new Error('Missing library folderId for Drive share');
    await this.drive.permissions.create({
      fileId: folderId,
      sendNotificationEmail: false,
      requestBody: {
        type: 'user',
        role: 'reader',
        emailAddress: email.toLowerCase(),
      },
    });
  }

  async unshareFolder(email: string, folderId = this.defaultLibraryFolderId): Promise<void> {
    if (!folderId) throw new Error('Missing library folderId for Drive unshare');
    const perms = await this.listPermissions(folderId);
    const target = email.toLowerCase();
    for (const perm of perms) {
      if (perm.emailAddress?.toLowerCase() === target) {
        await this.drive.permissions.delete({ fileId: folderId, permissionId: perm.id });
      }
    }
  }

  async listPermissions(folderId = this.defaultLibraryFolderId): Promise<DrivePermission[]> {
    if (!folderId) throw new Error('Missing folderId for listPermissions');
    const res = await this.drive.permissions.list({
      fileId: folderId,
      fields: 'permissions(id,type,role,emailAddress)',
    });
    return (res.data.permissions ?? [])
      .filter((p): p is drive_v3.Schema$Permission & { id: string } => Boolean(p.id))
      .map((p) => ({
        id: p.id,
        type: p.type ?? 'unknown',
        role: p.role ?? 'unknown',
        ...(p.emailAddress ? { emailAddress: p.emailAddress } : {}),
      }));
  }

  async downloadFile(fileId: string): Promise<Buffer> {
    const res = await this.drive.files.get(
      { fileId, alt: 'media' },
      { responseType: 'arraybuffer' },
    );
    return Buffer.from(res.data as ArrayBuffer);
  }

  async listFolderFiles(folderId: string): Promise<DriveFileSummary[]> {
    const res = await this.drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'files(id,name,size,mimeType)',
      pageSize: 100,
    });
    return (res.data.files ?? [])
      .filter((f): f is drive_v3.Schema$File & { id: string; name: string } => Boolean(f.id && f.name))
      .map((f) => ({
        fileId: f.id,
        name: f.name,
        bytes: Number(f.size ?? 0),
        mimeType: f.mimeType ?? 'application/octet-stream',
      }));
  }

  async storageQuota(): Promise<{ limitBytes: number; usageBytes: number }> {
    const res = await this.drive.about.get({ fields: 'storageQuota' });
    const q = res.data.storageQuota;
    return {
      limitBytes: Number(q?.limit ?? 0),
      usageBytes: Number(q?.usage ?? 0),
    };
  }

  private async ensureChildFolder(name: string, parentId?: string): Promise<string> {
    const parentQuery = parentId ? ` and '${parentId}' in parents` : '';
    const existing = await this.drive.files.list({
      q: `name = '${name}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false${parentQuery}`,
      fields: 'files(id)',
      pageSize: 1,
    });
    const foundId = existing.data.files?.[0]?.id;
    if (foundId) return foundId;

    const created = await this.drive.files.create({
      requestBody: {
        name,
        mimeType: 'application/vnd.google-apps.folder',
        ...(parentId ? { parents: [parentId] } : {}),
      },
      fields: 'id',
    });
    if (!created.data.id) throw new Error(`Failed to create Drive folder ${name}`);
    return created.data.id;
  }

  async ensureFolders(rootName = 'NovelVerse'): Promise<SettingsApp['driveFolders']> {
    const root = await this.ensureChildFolder(rootName);
    const [library, priv, backups] = await Promise.all([
      this.ensureChildFolder('library', root),
      this.ensureChildFolder('private', root),
      this.ensureChildFolder('backups', root),
    ]);
    const inbox = await this.ensureChildFolder('inbox', priv);
    return { root, library, private: priv, inbox, backups };
  }
}

export function createDriveClientFromEnv(libraryFolderId?: string): DriveStorage {
  const clientId = process.env.DRIVE_CLIENT_ID;
  const clientSecret = process.env.DRIVE_CLIENT_SECRET;
  const refreshToken = process.env.DRIVE_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Missing DRIVE_CLIENT_ID, DRIVE_CLIENT_SECRET, or DRIVE_REFRESH_TOKEN in worker env');
  }
  const oauth2 = new google.auth.OAuth2(clientId, clientSecret);
  oauth2.setCredentials({ refresh_token: refreshToken });
  const drive = google.drive({ version: 'v3', auth: oauth2 });
  return new DriveStorage(drive, libraryFolderId);
}

export function folderIdFor(folders: SettingsApp['driveFolders'], folder: DriveFolder): string {
  return folders[folder];
}

export async function authorizeDriveInteractive(clientId: string, clientSecret: string): Promise<string> {
  const port = 42813;
  const redirectUri = `http://127.0.0.1:${port}/oauth2callback`;
  const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  const authUrl = oauth2.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: ['https://www.googleapis.com/auth/drive'],
  });

  const code = await new Promise<string>((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      const url = new URL(req.url ?? '/', redirectUri);
      const authCode = url.searchParams.get('code');
      if (authCode) {
        res.end('NovelVerse Drive authorized. You may close this tab.');
        srv.close();
        resolve(authCode);
      } else {
        res.statusCode = 400;
        res.end('Missing code parameter.');
      }
    });
    srv.on('error', reject);
    srv.listen(port, '127.0.0.1', () => {
      console.log(`Open this URL to authorize Drive:\n${authUrl}`);
    });
  });

  const { tokens } = await oauth2.getToken(code);
  if (!tokens.refresh_token) {
    throw new Error('Google did not return a refresh_token. Revoke previous app access and retry.');
  }
  const envPath = path.resolve(import.meta.dirname, '../../.env');
  const existing = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const updated = existing.includes('DRIVE_REFRESH_TOKEN=')
    ? existing.replace(/DRIVE_REFRESH_TOKEN=.*/g, `DRIVE_REFRESH_TOKEN=${tokens.refresh_token}`)
    : `${existing.trimEnd()}\nDRIVE_REFRESH_TOKEN=${tokens.refresh_token}\n`;
  fs.writeFileSync(envPath, updated, 'utf8');
  return tokens.refresh_token;
}
