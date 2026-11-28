import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { audioKey, isPermanent, jobId, normalizeText, saigonDate, sha256Hex, type SettingsTts } from '@novelverse/shared';
import {
  consumeReaderTtsQuota,
  getAssetDriveFileId,
  getAudioAssetByKey,
  getReaderChapterProgress,
  getSettingsTts,
  getStoryAndChapter,
  isOwnerUid,
  linkChapterToAudio,
  markChapterAudioStale,
  saveNewAudioAsset,
} from '../data/audio.js';
import { createJobIfNotActive } from '../data/jobs.js';
import { getDriveFolders } from '../data/stories.js';
import { withGpu } from '../runner/gpuLock.js';
import { JobError, registerHandler, type Handler } from '../runner/handlers.js';
import type { DriveClient } from '../storage/drive.js';
import { encodeMp3 } from '../tts/encode.js';
import type { TtsProvider, TtsProviderId } from '../tts/provider.js';
import { synthesizeChapter } from '../tts/synthesize.js';
import { providersFromSettings } from '../tts/vieneu.js';

export { markChapterAudioStale };

export interface TtsHandlerDeps {
  resolveProviders?: (s: SettingsTts) => Promise<TtsProvider[]>;
  tmpRoot?: string;
}

async function pickHealthyProvider(providers: TtsProvider[]): Promise<TtsProvider[]> {
  const healthy: TtsProvider[] = [];
  for (const p of providers) {
    const h = await p.health();
    if (h.ok) healthy.push(p);
  }
  return healthy;
}

export function createTtsHandlers(drive: DriveClient, deps: TtsHandlerDeps = {}) {
  const tts: Handler<'tts'> = async (job, ctx) => {
    const { storyId, chapterNo } = job.payload;
    const settings = await getSettingsTts();
    const record = await getStoryAndChapter(storyId, chapterNo);
    if (!record) throw new JobError('INVALID_PAYLOAD', `Chapter ${storyId}#${chapterNo} not found`);

    const { story, chapter } = record;
    if (chapter.state !== 'ok' || !chapter.textAssetId) {
      throw new JobError('INVALID_PAYLOAD', `Chapter ${chapterNo} has no readable text`);
    }

    const owner = await isOwnerUid(job.createdBy, ctx.log);
    if (!owner) {
      if (story.visibility !== 'shared') {
        throw new JobError('FORBIDDEN', 'Reader cannot generate TTS for private story');
      }
      const currentNo = await getReaderChapterProgress(job.createdBy, storyId);
      if (chapterNo < currentNo || chapterNo > currentNo + settings.prefetchReader) {
        throw new JobError('FORBIDDEN', 'Chapter outside reader prefetch window');
      }
    }

    const textDriveId = await getAssetDriveFileId(chapter.textAssetId);
    if (!textDriveId) throw new JobError('DRIVE_ERROR', 'Missing text asset Drive ID');

    const rawText = (await drive.downloadFile(textDriveId)).toString('utf8');
    const cleanText = normalizeText(rawText.replace(/^#\s+.*\n+/, ''));
    const textHash = await sha256Hex(cleanText);

    const allProviders = await (deps.resolveProviders ?? providersFromSettings)(settings);
    const providers = await pickHealthyProvider(allProviders);
    if (providers.length === 0) {
      throw new JobError('TTS_UNAVAILABLE', 'No healthy TTS providers available');
    }

    const primary = providers[0]!;
    const primaryKey = await audioKey({
      textHash,
      providerId: primary.id,
      modelVersion: primary.modelVersion,
      voiceId: settings.voiceId,
    });

    if (await getAudioAssetByKey(primaryKey)) {
      await linkChapterToAudio(storyId, chapterNo, primaryKey);
      ctx.log.info({ audioKey: primaryKey, cacheHit: true }, 'Reused cached audioAsset');
      return { status: 'done', result: { audioKey: primaryKey, cacheHit: true } };
    }

    let ckpt =
      (job.checkpoint as
        | { doneChunks?: number[]; providerId?: TtsProviderId; quotaCharged?: boolean }
        | undefined) ?? {};
    if (!owner && !ckpt.quotaCharged) {
      const day = saigonDate(new Date(job.createdAt));
      const allowed = await consumeReaderTtsQuota(
        job.createdBy,
        day,
        settings.readerDailyTtsQuota,
      );
      if (!allowed) {
        throw new JobError('QUOTA_READER_TTS', `Exceeded ${settings.readerDailyTtsQuota} TTS chapters/day`);
      }
      ckpt = { ...ckpt, quotaCharged: true };
      await ctx.checkpoint(ckpt);
    }

    const tmpDir = path.join(deps.tmpRoot ?? os.tmpdir(), `nv-tts-${job.id.replace(/[:/\\]/g, '_')}`);
    const doneChunks = ckpt.doneChunks ?? [];

    const runSynthesis = () =>
      synthesizeChapter({
        text: cleanText,
        voiceId: settings.voiceId,
        providers,
        tmpDir,
        done: doneChunks,
        checkpointProviderId: ckpt.providerId,
        onCheckpoint: (done, providerId) =>
          ctx.checkpoint({ doneChunks: done, providerId, quotaCharged: !owner || Boolean(ckpt.quotaCharged) }),
        signal: ctx.signal,
      });

    let shouldCleanupTmp = false;
    try {
      const synth = primary.id === 'vieneu-gpu' ? await withGpu(runSynthesis) : await runSynthesis();
      const outMp3 = path.join(tmpDir, 'chapter.mp3');
      const encoded = await encodeMp3(synth.wavPaths, outMp3);
      const mp3Buf = fs.readFileSync(outMp3);

      const finalKey = await audioKey({
        textHash,
        providerId: synth.providerId,
        modelVersion: synth.modelVersion,
        voiceId: settings.voiceId,
      });

      const folders = await getDriveFolders();
      const folder: 'library' | 'private' = story.visibility === 'shared' ? 'library' : 'private';
      const targetFolderId = folders[folder];
      const uploaded = await drive.uploadFile(
        targetFolderId,
        `${storyId}-${String(chapterNo).padStart(4, '0')}-${finalKey.slice(0, 8)}.mp3`,
        mp3Buf,
        'audio/mpeg',
      );

      await saveNewAudioAsset({
        assetId: `audio_${finalKey}`,
        driveFileId: uploaded.fileId,
        folder,
        bytes: uploaded.bytes,
        sha256: uploaded.sha256,
        storyId,
        audioKey: finalKey,
        textHash,
        providerId: synth.providerId,
        modelVersion: synth.modelVersion,
        voiceId: settings.voiceId,
        durationSec: encoded.durationSec,
      });
      await linkChapterToAudio(storyId, chapterNo, finalKey);
      shouldCleanupTmp = true;
      ctx.log.info({ audioKey: finalKey, providerId: synth.providerId }, 'Generated TTS MP3');
      return { status: 'done', result: { audioKey: finalKey, providerId: synth.providerId } };
    } catch (err) {
      const perm = err instanceof JobError && isPermanent(err.code);
      if (perm || job.attempts + 1 >= job.maxAttempts) {
        shouldCleanupTmp = true;
      }
      throw err;
    } finally {
      if (shouldCleanupTmp) {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    }
  };

  const tts_range: Handler<'tts_range'> = async (job) => {
    const settings = await getSettingsTts();
    const { storyId, from, to } = job.payload;
    const nowIso = new Date().toISOString();
    let created = 0;

    for (let no = from; no <= to; no += 1) {
      const id = jobId('tts', [storyId, no, settings.voiceProfileId]);
      const outcome = await createJobIfNotActive({
        id,
        type: 'tts',
        payload: { storyId, chapterNo: no },
        priority: 10 + (no - from),
        runAfter: nowIso,
        createdBy: job.createdBy,
      });
      if (outcome === 'created') created += 1;
    }
    return { status: 'done', result: { created } };
  };

  return { tts, tts_range };
}

export function registerTtsHandlers(drive: DriveClient): void {
  const handlers = createTtsHandlers(drive);
  registerHandler('tts', handlers.tts);
  registerHandler('tts_range', handlers.tts_range);
}
