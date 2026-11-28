import { execFile } from 'node:child_process';
import console from 'node:console';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { promisify } from 'node:util';
import type { JobType } from '@novelverse/shared';
import { getAdminDb, loadWorkerEnv } from './data/firestore.js';
import { upsertMember } from './data/members.js';
import { getWorkers } from './data/workers.js';
import { exportFirestoreBackupZip, registerBackupHandlers, resolveDefaultBackupDir, restoreFirestoreBackupZip } from './jobs/backup.js';
import { registerImportHandlers } from './jobs/import.js';
import { registerLibraryHandlers } from './jobs/library.js';
import { registerMaintenanceHandlers } from './jobs/maintenance.js';
import { registerStudioPlanningHandlers } from './jobs/studio/planning.js';
import { registerStudioPublishHandlers } from './jobs/studio/publish.js';
import { registerStudioReviewHandlers } from './jobs/studio/review.js';
import { registerStudioVisualHandlers } from './jobs/studio/visual.js';
import { registerStudioWriteHandlers } from './jobs/studio/writeArc.js';
import { registerTranslateHandlers } from './jobs/translate.js';
import { registerTtsHandlers } from './jobs/tts.js';
import { registerUploadHandlers } from './jobs/upload.js';
import { runWorker } from './runner/queue.js';
import { adapterBySite } from './sources/registry.js';
import { authorizeDriveInteractive, createDriveClientFromEnv } from './storage/drive.js';
import { encodeMp3 } from './tts/encode.js';
import { synthesizeChapter } from './tts/synthesize.js';
import { VieNeuProvider } from './tts/vieneu.js';

const execFileAsync = promisify(execFile);

function registerBuiltinHandlers(): void {
  registerStudioPlanningHandlers();
  registerStudioWriteHandlers();
  registerStudioReviewHandlers();
  try {
    const drive = createDriveClientFromEnv();
    registerLibraryHandlers(drive);
    registerUploadHandlers(drive);
    registerTtsHandlers(drive);
    registerImportHandlers(drive);
    registerTranslateHandlers(drive);
    registerStudioPublishHandlers(drive);
    registerStudioVisualHandlers(drive);
    registerBackupHandlers(drive);
    registerMaintenanceHandlers(drive);
  } catch {
    // Drive credentials optional until auth-drive is run
  }
}

async function main(): Promise<void> {
  loadWorkerEnv();
  const [cmd, ...rest] = process.argv.slice(2);

  if (cmd === 'start') {
    registerBuiltinHandlers();
    const onlyIdx = rest.indexOf('--only');
    const onlyArg = onlyIdx >= 0 ? rest[onlyIdx + 1] : undefined;
    const only = onlyArg ? (onlyArg.split(',') as JobType[]) : undefined;
    const noGpu = rest.includes('--no-gpu');

    const ac = new AbortController();
    process.on('SIGINT', () => ac.abort());
    process.on('SIGTERM', () => ac.abort());
    console.log('Starting NovelVerse worker...', { only, noGpu });
    await runWorker({ only, noGpu, signal: ac.signal });
    return;
  }

  if (cmd === 'status') {
    console.log(JSON.stringify(await getWorkers(), null, 2));
    return;
  }

  if (cmd === 'auth-drive') {
    const id = process.env.DRIVE_CLIENT_ID;
    const secret = process.env.DRIVE_CLIENT_SECRET;
    if (!id || !secret) throw new Error('Set DRIVE_CLIENT_ID and DRIVE_CLIENT_SECRET in apps/worker/.env');
    await authorizeDriveInteractive(id, secret);
    console.log('Saved DRIVE_REFRESH_TOKEN to apps/worker/.env');
    return;
  }

  if (cmd === 'init-drive') {
    const drive = createDriveClientFromEnv();
    const rootName = process.env.FIRESTORE_EMULATOR_HOST ? 'NovelVerse-dev' : 'NovelVerse';
    const folders = await drive.ensureFolders(rootName);
    await getAdminDb().doc('settings/app').set(
      { schemaVersion: 1, clientAudioCacheMB: 500, driveFolders: folders },
      { merge: true },
    );
    console.log('Initialized Drive folders:', folders);
    return;
  }

  if (cmd === 'invite') {
    const email = rest.find((a) => !a.startsWith('--'));
    if (!email) throw new Error('Usage: nv-worker invite <email> [--owner]');
    const role = rest.includes('--owner') ? 'owner' : 'reader';
    const member = await upsertMember(email, role);
    console.log('Member upserted:', member);
    return;
  }

  if (cmd === 'bench-tts') {
    const modeIdx = rest.indexOf('--mode');
    const mode = (modeIdx >= 0 && rest[modeIdx + 1] === 'cpu' ? 'cpu' : 'gpu') as 'gpu' | 'cpu';
    const fileIdx = rest.indexOf('--text-file');
    const textFile = fileIdx >= 0 ? rest[fileIdx + 1] : undefined;
    const text = textFile
      ? fs.readFileSync(textFile, 'utf8')
      : 'Xin chào, đây là bài kiểm tra tốc độ tổng hợp giọng nói cho NovelVerse.';
    const provider = new VieNeuProvider(mode);
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nv-bench-'));
    const t0 = performance.now();
    try {
      const res = await synthesizeChapter({
        text,
        voiceId: 'default',
        providers: [provider],
        tmpDir,
        done: [],
        onCheckpoint: async () => undefined,
        signal: new AbortController().signal,
      });
      const mp3 = await encodeMp3(res.wavPaths, path.join(tmpDir, 'bench.mp3'));
      const elapsedSec = (performance.now() - t0) / 1000;
      let gpuTemp = 'n/a';
      try {
        const { stdout } = await execFileAsync('nvidia-smi', [
          '--query-gpu=temperature.gpu',
          '--format=csv,noheader',
        ]);
        gpuTemp = `${stdout.trim()}C`;
      } catch {
        // nvidia-smi optional
      }
      console.log({
        mode,
        audioDurationSec: mp3.durationSec,
        elapsedSec: Number(elapsedSec.toFixed(2)),
        realtimeFactor: Number((mp3.durationSec / elapsedSec).toFixed(2)),
        gpuTemp,
      });
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
    return;
  }

  if (cmd === 'test-adapter') {
    const site = rest.find((a) => !a.startsWith('--'));
    const liveIdx = rest.indexOf('--live');
    const liveUrl = liveIdx >= 0 ? rest[liveIdx + 1] : undefined;
    if (!site || !liveUrl) throw new Error('Usage: nv-worker test-adapter <site> --live <url>');
    const adapter = adapterBySite(site);
    if (!adapter) throw new Error(`Unknown adapter site: ${site}`);
    const meta = await adapter.fetchStory(liveUrl);
    const refs = await adapter.listChapters(liveUrl);
    const sample = refs.find((r) => !r.locked);
    const text = sample ? await adapter.fetchChapter(sample) : '';
    console.log({ meta, chapterCount: refs.length, sampleChars: text.length });
    return;
  }

  if (cmd === 'backup') {
    const out = await exportFirestoreBackupZip({ backupDir: resolveDefaultBackupDir() });
    console.log('Backup created:', out);
    return;
  }

  if (cmd === 'restore') {
    const zipPath = rest.find((a) => !a.startsWith('--'));
    if (!zipPath) throw new Error('Usage: nv-worker restore <zipPath> [--emulator]');
    if (rest.includes('--emulator') && !process.env.FIRESTORE_EMULATOR_HOST) {
      process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';
    }
    const res = await restoreFirestoreBackupZip(zipPath);
    console.log('Restore completed:', res);
    return;
  }

  console.log('Usage: nv-worker <start|status|auth-drive|init-drive|invite|bench-tts|test-adapter|backup|restore>');
}

const isEntry = process.argv[1]?.endsWith('cli.ts') || process.argv[1]?.endsWith('cli.js');
if (isEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
