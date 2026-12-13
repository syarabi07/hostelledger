import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const STATIC_DIR = path.join(ROOT_DIR, 'hostel-ledger-pwa');
const SW_PATH = path.join(STATIC_DIR, 'sw.js');

const VERSION_RE = /^(const VERSION\s*=\s*['"])([^'"]+)(['"];)/m;

export function computeSwVersion(swSource, staticDir = STATIC_DIR) {
  const hash = crypto.createHash('sha256');
  const normalizedSw = swSource.replace(VERSION_RE, '$1__VERSION__$3');
  hash.update('sw.js\0');
  hash.update(normalizedSw);

  const shellMatch = swSource.match(/const SHELL\s*=\s*\[([\s\S]*?)\];/);
  const entries = shellMatch
    ? Array.from(shellMatch[1].matchAll(/['"]([^'"]+)['"]/g), (m) => m[1])
    : [];

  const files = Array.from(new Set(entries.filter((e) => e && e !== './'))).sort();
  for (const rel of files) {
    const abs = path.join(staticDir, rel);
    if (!fs.existsSync(abs)) continue;
    hash.update('\0' + rel + '\0');
    hash.update(fs.readFileSync(abs));
  }

  return 'v-' + hash.digest('hex').slice(0, 10);
}

export function stampSwSource(swSource, staticDir = STATIC_DIR) {
  const nextVersion = computeSwVersion(swSource, staticDir);
  const nextSource = swSource.replace(VERSION_RE, `$1${nextVersion}$3`);
  return { version: nextVersion, source: nextSource, changed: nextSource !== swSource };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const current = fs.readFileSync(SW_PATH, 'utf8');
  const res = stampSwSource(current, STATIC_DIR);
  if (res.changed) {
    fs.writeFileSync(SW_PATH, res.source, 'utf8');
    console.log(`Updated sw.js VERSION -> ${res.version}`);
  } else {
    console.log(`sw.js VERSION up to date (${res.version})`);
  }
}
