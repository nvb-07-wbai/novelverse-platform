import { describe, expect, it, vi } from 'vitest';
import { DriveStorage } from './drive.js';

describe('worker storage/drive (T1.5)', () => {
  it('shares library folder only to specific user as reader and never anyone (SEC-30)', async () => {
    const createPerm = vi.fn(async () => ({ data: { id: 'p1' } }));
    const fakeApi = {
      permissions: { create: createPerm, list: vi.fn(), delete: vi.fn() },
      files: {},
      about: {},
    } as never;

    const storage = new DriveStorage(fakeApi, 'lib-folder-id');
    await storage.shareFolder('Reader@Example.com');

    expect(createPerm).toHaveBeenCalledWith({
      fileId: 'lib-folder-id',
      sendNotificationEmail: false,
      requestBody: {
        type: 'user',
        role: 'reader',
        emailAddress: 'reader@example.com',
      },
    });
  });
});
