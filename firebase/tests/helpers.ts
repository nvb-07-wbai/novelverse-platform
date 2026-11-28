import fs from 'node:fs';
import path from 'node:path';
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';

let testEnv: RulesTestEnvironment | undefined;

export async function getTestEnv(): Promise<RulesTestEnvironment> {
  if (!testEnv) {
    const rules = fs.readFileSync(path.resolve(__dirname, '../firestore.rules'), 'utf8');
    testEnv = await initializeTestEnvironment({
      projectId: 'novelverse-test',
      firestore: {
        rules,
        host: '127.0.0.1',
        port: 8080,
      },
    });
  }
  return testEnv;
}

export async function resetDb(): Promise<void> {
  const env = await getTestEnv();
  await env.clearFirestore();
}

export async function closeTestEnv(): Promise<void> {
  if (testEnv) {
    await testEnv.cleanup();
    testEnv = undefined;
  }
}

export async function seedDoc(docPath: string, data: Record<string, unknown>): Promise<void> {
  const env = await getTestEnv();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), docPath), data);
  });
}

export async function asOwner(email = 'owner@example.com', uid = 'owner-uid') {
  const env = await getTestEnv();
  return env.authenticatedContext(uid, { email, email_verified: true }).firestore();
}

export async function asReader(email = 'reader@example.com', uid = 'reader-uid') {
  const env = await getTestEnv();
  return env.authenticatedContext(uid, { email, email_verified: true }).firestore();
}

export async function asStranger() {
  const env = await getTestEnv();
  return env.unauthenticatedContext().firestore();
}
