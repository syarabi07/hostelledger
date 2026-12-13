import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { stampSwSource } from './scripts/stamp-sw.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const STATIC_DIR = path.join(__dirname, 'hostel-ledger-pwa');
const SW_PATH = path.join(STATIC_DIR, 'sw.js');

app.get('/sw.js', (_req, res, next) => {
  try {
    const raw = fs.readFileSync(SW_PATH, 'utf8');
    const stamped = stampSwSource(raw, STATIC_DIR);
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(stamped.source);
  } catch (err) {
    next(err);
  }
});

app.use(express.static(STATIC_DIR, {
  index: 'index.html',
  setHeaders(res, filePath) {
    if (filePath.endsWith('.webmanifest')) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    }
    if (
      filePath.endsWith('.html') ||
      filePath.endsWith('sw.js') ||
      filePath.endsWith('.js') ||
      filePath.endsWith('.css') ||
      filePath.endsWith('.webmanifest')
    ) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  }
}));

app.use((req, res, next) => {
  if (req.method !== 'GET' || path.extname(req.path)) return next();
  res.sendFile(path.join(STATIC_DIR, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Hostel Ledger server listening on http://0.0.0.0:${PORT}`);
});
