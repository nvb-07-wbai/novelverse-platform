import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { MemberSchema, type MemberRole } from '@novelverse/shared';
import { getFirebaseAuth, getFirestoreDb } from './firebase.js';

export type Unsubscribe = () => void;

export interface Session {
  uid: string;
  email: string;
  role: MemberRole;
  displayName: string;
}

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed_out' }
  | { status: 'not_invited'; email: string }
  | { status: 'authenticated'; session: Session };

export async function signIn(): Promise<void> {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  await signInWithPopup(getFirebaseAuth(), provider);
}

export async function signOut(): Promise<void> {
  await firebaseSignOut(getFirebaseAuth());
}

async function resolveMemberSession(user: User): Promise<Session | null> {
  const email = user.email?.toLowerCase();
  if (!email || !user.emailVerified) return null;

  const db = getFirestoreDb();
  const snap = await getDoc(doc(db, 'members', email));
  if (!snap.exists()) return null;

  const parsed = MemberSchema.safeParse(snap.data());
  if (!parsed.success || parsed.data.status !== 'active') return null;

  const now = new Date().toISOString();
  const profileRef = doc(db, 'profiles', user.uid);
  const profileSnap = await getDoc(profileRef);
  const displayName = user.displayName || email.split('@')[0] || 'Bạn đọc';

  if (!profileSnap.exists()) {
    await setDoc(profileRef, {
      uid: user.uid,
      email,
      displayName,
      prefs: { theme: 'light', fontSize: 18, lineHeight: 1.7, fontFamily: 'serif' },
      createdAt: now,
      lastSeenAt: now,
    });
  } else {
    await setDoc(profileRef, { lastSeenAt: now }, { merge: true });
  }

  return { uid: user.uid, email, role: parsed.data.role, displayName };
}

export function watchAuthState(cb: (state: AuthState) => void): Unsubscribe {
  cb({ status: 'loading' });
  return onAuthStateChanged(getFirebaseAuth(), async (user) => {
    if (!user) {
      cb({ status: 'signed_out' });
      return;
    }
    try {
      const session = await resolveMemberSession(user);
      if (!session) {
        const deniedEmail = user.email ?? '';
        await firebaseSignOut(getFirebaseAuth());
        cb({ status: 'not_invited', email: deniedEmail });
        return;
      }
      cb({ status: 'authenticated', session });
    } catch {
      const deniedEmail = user.email ?? '';
      await firebaseSignOut(getFirebaseAuth());
      cb({ status: 'not_invited', email: deniedEmail });
    }
  });
}

export function watchSession(cb: (session: Session | null) => void): Unsubscribe {
  return watchAuthState((state) => {
    if (state.status === 'authenticated') {
      cb(state.session);
    } else if (state.status === 'signed_out' || state.status === 'not_invited') {
      cb(null);
    }
  });
}
