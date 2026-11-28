import js from '@eslint/js';
import tseslint from 'typescript-eslint';

const RESTRICTED_SDKS = [
  {
    group: ['firebase', 'firebase/*'],
    message: 'Import Firebase only inside apps/web/src/data/**.',
  },
  {
    group: ['firebase-admin', 'firebase-admin/*'],
    message: 'Import firebase-admin only inside apps/worker/src/data/**.',
  },
  {
    group: ['googleapis'],
    message: 'Import googleapis only inside apps/worker/src/storage/**.',
  },
  {
    group: ['@google/genai'],
    message: 'Import @google/genai only inside apps/worker/src/ai/gateway.ts.',
  },
];

function restrictImportsExcept(allowedGroups = []) {
  const allowed = new Set(allowedGroups);
  const patterns = RESTRICTED_SDKS.filter((rule) => !rule.group.some((g) => allowed.has(g)));
  return {
    'no-restricted-imports': ['error', { patterns }],
  };
}

export default tseslint.config(
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/.venv/**', 'backups/**', 'logs/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      ...restrictImportsExcept(),
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['apps/web/src/components/SafeMarkdown.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]',
          message: 'Use SafeMarkdown instead of dangerouslySetInnerHTML (SEC-20).',
        },
      ],
    },
  },
  {
    files: ['apps/web/src/data/**/*.ts', 'firebase/tests/**/*.ts'],
    rules: restrictImportsExcept(['firebase', 'firebase/*']),
  },
  {
    files: ['apps/worker/src/data/**/*.ts'],
    rules: restrictImportsExcept(['firebase-admin', 'firebase-admin/*']),
  },
  {
    files: ['apps/worker/src/storage/**/*.ts'],
    rules: restrictImportsExcept(['googleapis']),
  },
  {
    files: ['apps/worker/src/ai/gateway.ts'],
    rules: restrictImportsExcept(['@google/genai']),
  },
);
