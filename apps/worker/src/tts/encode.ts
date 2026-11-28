import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { JobError } from '../runner/handlers.js';

const execFileAsync = promisify(execFile);

export async function probeDurationSec(filePath: string): Promise<number> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    filePath,
  ]);
  const val = Number.parseFloat(stdout.trim());
  if (!Number.isFinite(val)) {
    throw new Error(`Could not parse duration from ffprobe output: ${stdout}`);
  }
  return val;
}

export async function encodeMp3(
  wavPaths: readonly string[],
  outPath: string,
): Promise<{ durationSec: number; bytes: number }> {
  if (wavPaths.length === 0) {
    throw new JobError('INVALID_PAYLOAD', 'No WAV files to encode');
  }
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const listPath = path.join(path.dirname(outPath), `concat-${Date.now()}.txt`);
  const listContent = wavPaths
    .map((p) => `file '${path.resolve(p).replace(/'/g, "'\\''")}'`)
    .join('\n');
  fs.writeFileSync(listPath, listContent, 'utf8');

  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-af',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-ar',
      '24000',
      '-ac',
      '1',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '64k',
      '-map_metadata',
      '-1',
      '-write_xing',
      '0',
      '-id3v2_version',
      '0',
      outPath,
    ]);
  } finally {
    fs.rmSync(listPath, { force: true });
  }

  const [durationSec, stat] = await Promise.all([
    probeDurationSec(outPath),
    fs.promises.stat(outPath),
  ]);
  return { durationSec, bytes: stat.size };
}
