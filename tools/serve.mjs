// =============================================================================
// serve.mjs — a tiny local web server, no extra packages needed.
//
// Browsers refuse to load data files when index.html is opened by
// double-click (file://). This server fixes that.
//
// Run:   node tools/serve.mjs          then open http://localhost:8000
//        PORT=9000 node tools/serve.mjs   (another port)
//        node tools/serve.mjs --preview   (the site with the preview of historical maps instead of
//                                          the maps of the source: tools/historical/build.mjs)
// =============================================================================

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Preview of historical maps: a file found there is served instead of the same file in data/
const PREVIEW = process.argv.includes('--preview') ? path.join(ROOT, 'Claude outputs', 'historical', 'preview') : null;
if (PREVIEW && !fs.existsSync(path.join(PREVIEW, 'index.json'))) { console.error('No preview yet: node tools/historical/build.mjs'); process.exit(1); }
const PORT = Number(process.env.PORT) || 8000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.md': 'text/plain; charset=utf-8',
};

http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.normalize(path.join(ROOT, urlPath));
  if (!file.startsWith(ROOT)) { res.writeHead(403); res.end(); return; }
  const inData = path.relative(path.join(ROOT, 'data'), file);
  if (PREVIEW && inData && !inData.startsWith('..') && fs.existsSync(path.join(PREVIEW, inData))) file = path.join(PREVIEW, inData);
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.readFile(file, (err, body) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(body);
  });
}).listen(PORT, () => {
  console.log(`History map${PREVIEW ? ', PREVIEW of historical maps' : ''}: http://localhost:${PORT}  (Ctrl+C to stop)`);
});
