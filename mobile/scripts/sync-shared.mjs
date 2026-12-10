import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const mobileRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(mobileRoot, '..');

const FILES_TO_SYNC = [
  {
    src: path.join(repoRoot, 'src', 'types', 'bingo.ts'),
    dest: path.join(mobileRoot, 'src', 'shared', 'types', 'bingo.ts'),
  },
  {
    src: path.join(repoRoot, 'src', 'types', 'wallet.ts'),
    dest: path.join(mobileRoot, 'src', 'shared', 'types', 'wallet.ts'),
  },
  {
    src: path.join(repoRoot, 'src', 'utils', 'bingoRules.ts'),
    dest: path.join(mobileRoot, 'src', 'shared', 'utils', 'bingoRules.ts'),
  },
  {
    src: path.join(repoRoot, 'src', 'utils', 'translations.ts'),
    dest: path.join(mobileRoot, 'src', 'shared', 'utils', 'translations.ts'),
  },
];

let syncedCount = 0;
for (const entry of FILES_TO_SYNC) {
  if (!fs.existsSync(entry.src)) {
    throw new Error(`Canonical shared file missing: ${entry.src}`);
  }
  const content = fs.readFileSync(entry.src, 'utf8');
  const header = `// AUTO-SYNCED FROM ROOT (${path.relative(repoRoot, entry.src).replace(/\\/g, '/')}) — DO NOT EDIT DIRECTLY\n`;
  const nextContent = header + content;
  fs.mkdirSync(path.dirname(entry.dest), { recursive: true });
  const prevContent = fs.existsSync(entry.dest) ? fs.readFileSync(entry.dest, 'utf8') : null;
  if (prevContent !== nextContent) {
    fs.writeFileSync(entry.dest, nextContent, 'utf8');
    syncedCount += 1;
  }
}

console.log(`[sync-shared] Verified ${FILES_TO_SYNC.length} shared modules (${syncedCount} updated).`);
