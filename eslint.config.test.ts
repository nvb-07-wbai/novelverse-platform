import path from 'node:path';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const rootDir = process.cwd();
const eslint = new ESLint({ cwd: rootDir });

async function lintErrors(relPath: string, code: string) {
  const results = await eslint.lintText(code, {
    filePath: path.resolve(rootDir, relPath),
  });
  return results[0]?.messages.map((m) => m.ruleId) ?? [];
}

describe('ESLint import boundaries (AC-08.1, D-23)', () => {
  it('blocks firebase/firestore outside apps/web/src/data', async () => {
    const rules = await lintErrors(
      'apps/web/src/features/x.ts',
      "import { doc } from 'firebase/firestore';\nexport const x = doc;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('blocks @google/genai in apps/worker/src/jobs', async () => {
    const rules = await lintErrors(
      'apps/worker/src/jobs/x.ts',
      "import { GoogleGenAI } from '@google/genai';\nexport const x = GoogleGenAI;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('blocks googleapis in apps/web/src/features', async () => {
    const rules = await lintErrors(
      'apps/web/src/features/y.ts',
      "import { google } from 'googleapis';\nexport const y = google;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('blocks @google/genai outside ai/gateway.ts', async () => {
    const rules = await lintErrors(
      'apps/worker/src/jobs/y.ts',
      "import { GoogleGenAI } from '@google/genai';\nexport const y = GoogleGenAI;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('blocks firebase-admin outside apps/worker/src/data', async () => {
    const rules = await lintErrors(
      'apps/worker/src/jobs/z.ts',
      "import { initializeApp } from 'firebase-admin/app';\nexport const z = initializeApp;\n",
    );
    expect(rules).toContain('no-restricted-imports');
  });

  it('allows boundary modules to import their designated SDKs', async () => {
    expect(
      await lintErrors('apps/web/src/data/x.ts', "import { doc } from 'firebase/firestore';\nexport const x = doc;\n"),
    ).not.toContain('no-restricted-imports');
    expect(
      await lintErrors(
        'apps/worker/src/data/x.ts',
        "import { initializeApp } from 'firebase-admin/app';\nexport const x = initializeApp;\n",
      ),
    ).not.toContain('no-restricted-imports');
    expect(
      await lintErrors(
        'apps/worker/src/storage/drive.ts',
        "import { google } from 'googleapis';\nexport const x = google;\n",
      ),
    ).not.toContain('no-restricted-imports');
    expect(
      await lintErrors(
        'apps/worker/src/ai/gateway.ts',
        "import { GoogleGenAI } from '@google/genai';\nexport const x = GoogleGenAI;\n",
      ),
    ).not.toContain('no-restricted-imports');
  });

  it('forbids dangerouslySetInnerHTML outside SafeMarkdown.tsx (SEC-20)', async () => {
    const blocked = await lintErrors(
      'apps/web/src/features/Bad.tsx',
      'export function Bad() { return <div dangerouslySetInnerHTML={{ __html: "x" }} />; }\n',
    );
    expect(blocked).toContain('no-restricted-syntax');

    const allowed = await lintErrors(
      'apps/web/src/components/SafeMarkdown.tsx',
      'export function SafeMarkdown() { return <div dangerouslySetInnerHTML={{ __html: "x" }} />; }\n',
    );
    expect(allowed).not.toContain('no-restricted-syntax');
  });
});
