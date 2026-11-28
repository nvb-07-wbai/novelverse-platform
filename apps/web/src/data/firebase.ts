import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';

let appInstance: FirebaseApp | undefined;
let authInstance: Auth | undefined;
let dbInstance: Firestore | undefined;
let emulatorsConnected = false;

export function getFirebaseApp(): FirebaseApp {
  if (!appInstance) {
    const existing = getApps()[0];
    appInstance =
      existing ??
      initializeApp({
        apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'demo-local-key',
        authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'demo-novelverse.firebaseapp.com',
        projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'demo-novelverse',
        appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:000:web:000',
      });
  }
  return appInstance;
}

function maybeConnectEmulators(auth: Auth, db: Firestore): void {
  if (emulatorsConnected) return;
  const useEmulator =
    import.meta.env.VITE_USE_EMULATOR === 'true' ||
    (typeof window !== 'undefined' && window.location.hostname === 'localhost' && !import.meta.env.VITE_FIREBASE_API_KEY);
  if (useEmulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    emulatorsConnected = true;
  }
}

export function getFirebaseAuth(): Auth {
  if (!authInstance) {
    authInstance = getAuth(getFirebaseApp());
    const db = getFirestore(getFirebaseApp());
    dbInstance = db;
    maybeConnectEmulators(authInstance, db);
  }
  return authInstance;
}

export function getFirestoreDb(): Firestore {
  if (!dbInstance) {
    getFirebaseAuth();
  }
  return dbInstance!;
}
