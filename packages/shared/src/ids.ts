import type { JobType } from './jobs.js';

export const AUDIO_FORMAT_VERSION = 'mp3-cbr64-mono-24k-v1';

export interface AudioKeyInput {
  textHash: string;
  providerId: string;
  modelVersion: string;
  voiceId: string;
}

export function jobId(type: JobType, parts: (string | number)[]): string {
  return parts.length === 0 ? type : `${type}:${parts.join(':')}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function audioKey(input: AudioKeyInput): Promise<string> {
  const raw = [
    input.textHash,
    input.providerId,
    input.modelVersion,
    input.voiceId,
    AUDIO_FORMAT_VERSION,
  ].join('|');
  return sha256Hex(raw);
}

export function slugify(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
