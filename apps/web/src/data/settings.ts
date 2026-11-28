import { doc, getDoc, setDoc } from 'firebase/firestore';
import {
  AudioAssetSchema,
  SettingsAiSchema,
  SettingsAppSchema,
  SettingsTtsSchema,
  type AudioAsset,
  type SettingsAi,
  type SettingsApp,
  type SettingsTts,
} from '@novelverse/shared';
import { getFirestoreDb } from './firebase.js';

export async function getSettingsApp(): Promise<SettingsApp | null> {
  const snap = await getDoc(doc(getFirestoreDb(), 'settings', 'app'));
  if (!snap.exists()) return null;
  return SettingsAppSchema.parse(snap.data());
}

export async function getSettingsTts(): Promise<SettingsTts> {
  const snap = await getDoc(doc(getFirestoreDb(), 'settings', 'tts'));
  if (!snap.exists()) {
    return SettingsTtsSchema.parse({
      providerChain: ['vieneu-gpu', 'vieneu-cpu'],
      voiceProfileId: 'vp1',
      voiceId: 'default',
    });
  }
  return SettingsTtsSchema.parse(snap.data());
}

export async function saveSettingsTts(next: SettingsTts): Promise<void> {
  const valid = SettingsTtsSchema.parse(next);
  await setDoc(doc(getFirestoreDb(), 'settings', 'tts'), valid);
}

export async function getSettingsAi(): Promise<SettingsAi> {
  const snap = await getDoc(doc(getFirestoreDb(), 'settings', 'ai'));
  if (!snap.exists()) {
    return SettingsAiSchema.parse({
      models: { translate: ['gemini-2.5-flash'] },
      dailyTokenBudget: 250_000,
    });
  }
  return SettingsAiSchema.parse(snap.data());
}

export async function saveSettingsAi(next: SettingsAi): Promise<void> {
  const valid = SettingsAiSchema.parse(next);
  await setDoc(doc(getFirestoreDb(), 'settings', 'ai'), valid);
}

export async function getAudioAsset(audioKey: string): Promise<AudioAsset | null> {
  const snap = await getDoc(doc(getFirestoreDb(), 'audioAssets', audioKey));
  if (!snap.exists()) return null;
  return AudioAssetSchema.parse(snap.data());
}
