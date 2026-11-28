import { collection, doc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { MemberSchema, type Member } from '@novelverse/shared';
import { getFirestoreDb } from './firebase.js';

export async function listMembers(): Promise<Member[]> {
  const snap = await getDocs(collection(getFirestoreDb(), 'members'));
  return snap.docs
    .map((d) => MemberSchema.safeParse(d.data()))
    .filter((r) => r.success)
    .map((r) => r.data);
}

export async function inviteMember(rawEmail: string): Promise<Member> {
  const email = rawEmail.trim().toLowerCase();
  const member: Member = MemberSchema.parse({
    email,
    role: 'reader',
    status: 'active',
    driveShared: false,
    invitedAt: new Date().toISOString(),
  });
  await setDoc(doc(getFirestoreDb(), 'members', email), member);
  return member;
}

export async function revokeMember(rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  await updateDoc(doc(getFirestoreDb(), 'members', email), { status: 'revoked' });
}
