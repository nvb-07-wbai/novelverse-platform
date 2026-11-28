import {
  ChapterSchema,
  GlossaryTermSchema,
  normalizeText,
  sha256Hex,
  slugify,
  StorySchema,
  TranslateOutputSchema,
  type GlossaryTerm,
} from '@novelverse/shared';
import { generate, QuotaError } from '../ai/gateway.js';
import { translateWithOllama } from '../ai/ollama.js';
import { buildTranslatePrompt } from '../ai/prompts/translate.js';
import { getAssetDriveFileId, markChapterAudioStale } from '../data/audio.js';
import { getAdminDb } from '../data/firestore.js';
import { getDriveFolders, padChapterNo } from '../data/stories.js';
import { registerHandler, type Handler } from '../runner/handlers.js';
import type { DriveClient } from '../storage/drive.js';

export interface TranslateHandlerDeps {
  generateFn?: typeof generate;
  ollamaFn?: typeof translateWithOllama;
}

async function loadGlossary(storyId: string): Promise<GlossaryTerm[]> {
  const snap = await getAdminDb().collection(`stories/${storyId}/glossary`).get();
  return snap.docs
    .map((d) => GlossaryTermSchema.safeParse({ ...d.data(), id: d.id }))
    .filter((r) => r.success)
    .map((r) => r.data);
}

export function createTranslateHandlers(drive: DriveClient, deps: TranslateHandlerDeps = {}) {
  const translate: Handler<'translate'> = async (job, ctx) => {
    const db = getAdminDb();
    const { storyId, from, to, engine, retranslate } = job.payload;
    const storySnap = await db.doc(`stories/${storyId}`).get();
    if (!storySnap.exists) return { status: 'done', result: { translated: 0 } };
    const story = StorySchema.parse({ ...storySnap.data(), id: storySnap.id });
    const folders = await getDriveFolders();
    const targetFolder = story.visibility === 'shared' ? folders.library : folders.private;

    const doneUpTo = ((job.checkpoint as { doneUpTo?: number } | undefined)?.doneUpTo ?? from - 1);
    const startNo = Math.max(from, doneUpTo + 1);
    let translatedCount = 0;

    for (let no = startNo; no <= to; no += 1) {
      if (await ctx.isCancelled()) return { status: 'done', result: { translated: translatedCount, cancelled: true } };

      const no4 = padChapterNo(no);
      const chapSnap = await db.doc(`stories/${storyId}/chapters/${no4}`).get();
      if (!chapSnap.exists) continue;
      const chap = ChapterSchema.parse(chapSnap.data());

      if (!retranslate && chap.state !== 'raw_only') continue;
      const assetId = chap.rawAssetId ?? chap.textAssetId;
      if (!assetId) continue;

      const driveFileId = await getAssetDriveFileId(assetId);
      if (!driveFileId) continue;
      const rawText = (await drive.downloadFile(driveFileId)).toString('utf8');
      const glossary = await loadGlossary(storyId);
      const approved = glossary.filter((g) => g.status === 'approved');

      let translatedText = '';
      let newTerms: { source: string; target: string; type: GlossaryTerm['type'] }[] = [];

      if (engine === 'ollama') {
        translatedText = await (deps.ollamaFn ?? translateWithOllama)(rawText, approved);
      } else {
        try {
          const prompt = buildTranslatePrompt(rawText, approved);
          const aiRes = await (deps.generateFn ?? generate)({
            feature: 'translate',
            jobId: job.id,
            system: prompt.system,
            content: prompt.content,
            schema: TranslateOutputSchema,
            maxOutputTokens: 4096,
          });
          translatedText = aiRes.data.translated_text;
          newTerms = aiRes.data.new_terms ?? [];
        } catch (err) {
          if (err instanceof QuotaError) {
            return { status: 'paused_quota' };
          }
          throw err;
        }
      }

      for (const term of approved) {
        if (rawText.includes(term.source) && !translatedText.includes(term.target)) {
          ctx.log.warn({ source: term.source, target: term.target, chapterNo: no }, 'Approved glossary term missing in translation');
        }
      }

      const cleanOut = normalizeText(translatedText);
      const textHash = await sha256Hex(cleanOut);
      const uploaded = await drive.uploadFile(
        targetFolder,
        `${storyId}-${no4}.txt`,
        Buffer.from(`# ${chap.title}\n\n${cleanOut}`, 'utf8'),
        'text/plain; charset=utf-8',
      );

      const textAssetId = `asset_${storyId}_${no4}_vi`;
      const now = new Date().toISOString();
      await db.doc(`assets/${textAssetId}`).set({
        id: textAssetId,
        kind: 'chapter_text',
        driveFileId: uploaded.fileId,
        folder: story.visibility === 'shared' ? 'library' : 'private',
        mime: 'text/plain; charset=utf-8',
        bytes: uploaded.bytes,
        sha256: uploaded.sha256,
        storyId,
        createdAt: now,
      });

      const hashChanged = chap.textHash && chap.textHash !== textHash;
      await db.doc(`stories/${storyId}/chapters/${no4}`).update({
        state: 'ok',
        textAssetId,
        textHash,
        wordCount: cleanOut ? cleanOut.split(/\s+/).length : 0,
        translation: { status: 'done', engine },
        updatedAt: now,
      });
      if (hashChanged && chap.audio.status === 'ready') {
        await markChapterAudioStale(storyId, no);
      }

      for (const t of newTerms) {
        if (glossary.some((g) => g.source === t.source)) continue;
        const termId = slugify(t.target) || slugify(t.source) || `term-${Date.now()}`;
        const termRef = db.doc(`stories/${storyId}/glossary/${termId}`);
        if (!(await termRef.get()).exists) {
          await termRef.set({
            id: termId,
            source: t.source,
            target: t.target,
            type: t.type,
            status: 'suggested',
            firstChapter: no,
          });
        }
      }

      translatedCount += 1;
      await ctx.checkpoint({ doneUpTo: no });
      await ctx.progress(no - from + 1, to - from + 1);
    }

    return { status: 'done', result: { translated: translatedCount } };
  };

  return { translate };
}

export function registerTranslateHandlers(drive: DriveClient): void {
  const handlers = createTranslateHandlers(drive);
  registerHandler('translate', handlers.translate);
}
