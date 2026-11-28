import console from 'node:console';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const distDir = path.resolve('apps/web/dist');
if (!fs.existsSync(distDir)) {
  console.log('apps/web/dist does not exist yet; skipping bundle secret scan.');
  process.exit(0);
}

function readAllowedFirebaseKey() {
  if (process.env.VITE_FIREBASE_API_KEY) return process.env.VITE_FIREBASE_API_KEY;
  for (const rel of ['apps/web/.env.local', 'apps/web/.env']) {
    const full = path.resolve(rel);
    if (!fs.existsSync(full)) continue;
    const match = fs.readFileSync(full, 'utf8').match(/^VITE_FIREBASE_API_KEY=(.+)$/m);
    if (match?.[1]) return match[1].trim();
  }
  return '';
}

const allowedFirebaseKey = readAllowedFirebaseKey();
const keyPattern = /AIza[0-9A-Za-z_-]{35}/g;

function walk(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries.flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(full) : [full];
  });
}

const violations = [];
for (const file of walk(distDir)) {
  if (!/\.(js|mjs|html|css|json)$/.test(file)) continue;
  const content = fs.readFileSync(file, 'utf8');
  for (const match of content.matchAll(keyPattern)) {
    if (match[0] !== allowedFirebaseKey) {
      violations.push(
        `${path.relative(process.cwd(), file)}: unexpected Google API key (${match[0].slice(0, 8)}...)`,
      );
    }
  }
}

if (violations.length > 0) {
  console.error('Bundle secret check failed:\n' + violations.join('\n'));
  process.exit(1);
}

console.log('check:bundle passed.');
