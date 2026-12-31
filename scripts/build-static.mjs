// Builds a static deployment folder (dist/) for Vercel (or any static host).
// Copies public/, shared/, and vendored Three.js files, and writes dist/config.js
// pointing to process.env.BACKEND_URL (if set) for WebSocket & /api/auth/* calls.

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

fs.rmSync(DIST, { recursive: true, force: true });
fs.mkdirSync(DIST, { recursive: true });

fs.cpSync(path.join(ROOT, 'public'), DIST, { recursive: true });
fs.cpSync(path.join(ROOT, 'shared'), path.join(DIST, 'shared'), { recursive: true });
fs.cpSync(path.join(ROOT, 'node_modules', 'three', 'build'), path.join(DIST, 'vendor', 'three'), { recursive: true });
fs.cpSync(path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm'), path.join(DIST, 'vendor', 'three-addons'), { recursive: true });

const backendUrl = (process.env.BACKEND_URL || process.env.VITE_BACKEND_URL || '').trim().replace(/\/$/, '');
fs.writeFileSync(
  path.join(DIST, 'config.js'),
  `window.RA_SERVER_URL = ${JSON.stringify(backendUrl)};\n`,
  'utf8',
);

console.log(`Built dist/ successfully (BACKEND_URL=${backendUrl || '(same-origin)'})`);
