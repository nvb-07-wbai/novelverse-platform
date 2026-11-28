import fs from 'node:fs';
import path from 'node:path';
import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

let appInstance: App | undefined;
let dbInstance: Firestore | undefined;

export function loadWorkerEnv(): void {
  const envPath = path.resolve(import.meta.dirname, '../../.env');
  if (fs.existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
  }
}

export function getAdminApp(): App {
  if (!appInstance) {
    loadWorkerEnv();
    const existing = getApps()[0];
    if (existing) {
      appInstance = existing;
    } else {
      const projectId = process.env.FIREBASE_PROJECT_ID || 'novelverse-test';
      const rawSaPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
      const saPath = rawSaPath ? path.resolve(import.meta.dirname, '../..', rawSaPath) : undefined;
      if (!process.env.FIRESTORE_EMULATOR_HOST && saPath && fs.existsSync(saPath)) {
        const serviceAccount = JSON.parse(fs.readFileSync(saPath, 'utf8'));
        appInstance = initializeApp({ credential: cert(serviceAccount), projectId });
      } else {
        appInstance = initializeApp({ projectId });
      }
    }
  }
  return appInstance;
}

export function getAdminDb(): Firestore {
  if (!dbInstance) {
    dbInstance = getFirestore(getAdminApp());
    if (!process.env.FIRESTORE_EMULATOR_HOST) {
      dbInstance.settings({ preferRest: true, ignoreUndefinedProperties: true });
    }
  }
  return dbInstance;
}
