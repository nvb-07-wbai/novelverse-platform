import console from 'node:console';
import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { CheckChapterOutputSchema, type BibleEntry } from '@novelverse/shared';
import { generate } from '../src/ai/gateway.js';
import { buildCheckChapterPrompt } from '../src/ai/prompts/studioWrite.js';
import { assembleWritingContext } from '../src/jobs/studio/context.js';

interface ExpectedCase {
  chapterNo: number;
  expectCritical: boolean;
  reason: string;
}

export async function runViolationEval(
  fixturesDir: string,
  generateFn: typeof generate = generate,
): Promise<{
  total: number;
  correct: number;
  criticalRecall: number;
  results: { chapterNo: number; expected: boolean; detectedCritical: boolean }[];
}> {
  const bibleRaw = JSON.parse(
    await fs.readFile(path.join(fixturesDir, 'bible.json'), 'utf8'),
  ) as Array<{ id: string; kind: BibleEntry['kind']; title: string; body: string }>;
  const expected = JSON.parse(
    await fs.readFile(path.join(fixturesDir, 'expected.json'), 'utf8'),
  ) as ExpectedCase[];

  const bible: BibleEntry[] = bibleRaw.map((b) => ({
    ...b,
    keys: [],
    alwaysInclude: true,
    version: 1,
    suggestionState: 'kept',
    updatedAt: '2026-11-27T00:00:00.000Z',
  }));

  const results: { chapterNo: number; expected: boolean; detectedCritical: boolean }[] = [];
  let expectedCriticals = 0;
  let caughtCriticals = 0;
  let correct = 0;

  for (const item of expected) {
    const chText = await fs.readFile(
      path.join(fixturesDir, 'chapters', `${String(item.chapterNo).padStart(4, '0')}.md`),
      'utf8',
    );
    const wctx = assembleWritingContext({
      project: {
        id: 'eval',
        title: 'Eval',
        mode: 'original',
        genres: ['Tiên Hiệp'],
        targetChapters: 5,
        status: 'writing',
        language: 'vi',
        skillIds: [],
        imagePromptsEnabled: false,
        characterCards: [],
        createdAt: '2026-11-27T00:00:00.000Z',
        updatedAt: '2026-11-27T00:00:00.000Z',
      },
      arc: {
        id: 'arc-01',
        no: 1,
        title: 'Arc Eval',
        goal: 'Luyện kiếm tại Thanh Vân Tông',
        ending: 'Lên đường xuống núi',
        startChapter: 1,
        endChapter: 5,
        status: 'approved',
        chapterOutlines: [],
      },
      chapterNo: item.chapterNo,
      bible,
      skills: [],
      ledger: {
        id: 'current',
        stale: false,
        version: 1,
        lastChapterNo: 0,
        characters: { ly_han: { realm: 'Luyện Khí 3' }, tran_mac: { alive: false } },
        world: { year: 100 },
        updatedAt: '2026-11-27T00:00:00.000Z',
      },
      priorChapters: [],
    });

    const prompt = buildCheckChapterPrompt(wctx, chText, false);
    const res = await generateFn({
      feature: 'check_chapter',
      jobId: `eval-${item.chapterNo}`,
      system: prompt.system,
      content: prompt.content,
      schema: CheckChapterOutputSchema,
      maxOutputTokens: 2048,
    });

    const detectedCritical =
      res.data.outline_deviation.affects_arc_ending ||
      res.data.violations.some((v) => v.severity === 'critical');

    if (item.expectCritical) {
      expectedCriticals += 1;
      if (detectedCritical) caughtCriticals += 1;
    }
    if (detectedCritical === item.expectCritical) correct += 1;
    results.push({ chapterNo: item.chapterNo, expected: item.expectCritical, detectedCritical });
  }

  return {
    total: expected.length,
    correct,
    criticalRecall: expectedCriticals > 0 ? caughtCriticals / expectedCriticals : 1,
    results,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = path.resolve(process.cwd(), 'test-fixtures/violations');
  const summary = await runViolationEval(dir);
  console.log(JSON.stringify(summary, null, 2));
  if (summary.criticalRecall < 1) {
    process.exitCode = 1;
  }
}
