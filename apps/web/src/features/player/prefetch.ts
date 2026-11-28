import { jobId, type Chapter, type PayloadOf } from '@novelverse/shared';

export interface PlannedTtsJob {
  id: string;
  payload: PayloadOf<'tts'>;
  priority: number;
}

export function planPrefetch(i: {
  storyId: string;
  chapters: readonly Chapter[];
  from: number;
  n: number;
  voiceProfileId: string;
}): PlannedTtsJob[] {
  const byNo = new Map(i.chapters.map((c) => [c.no, c]));
  const planned: PlannedTtsJob[] = [];

  for (let offset = 0; offset <= i.n; offset += 1) {
    const no = i.from + offset;
    const ch = byNo.get(no);
    if (!ch) continue;
    if (ch.state !== 'ok') continue;
    if (ch.audio.status === 'ready') continue;

    planned.push({
      id: jobId('tts', [i.storyId, no, i.voiceProfileId]),
      payload: { storyId: i.storyId, chapterNo: no },
      priority: offset,
    });
  }
  return planned;
}

export async function enqueuePrefetch(
  jobs: readonly PlannedTtsJob[],
  enqueueFn: (
    type: 'tts',
    payload: PayloadOf<'tts'>,
    opts?: { id?: string; priority?: number },
  ) => Promise<'created' | 'exists'>,
): Promise<{ created: number; exists: number }> {
  let created = 0;
  let exists = 0;
  for (const job of jobs) {
    const res = await enqueueFn('tts', job.payload, { id: job.id, priority: job.priority });
    if (res === 'created') created += 1;
    else exists += 1;
  }
  return { created, exists };
}
