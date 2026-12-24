// =============================================================================
// paths.mjs — where the historical direction keeps its files, and the pinned Natural Earth.
// The outlines of the units (13 MB) are not in git: they are kept in tools/.cache and checked
// by their hash; if the file is missing, exactly this version is downloaded again.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const REG = path.join(ROOT, 'corrections', 'historical');
export const CACHE = path.join(ROOT, 'tools', '.cache', 'historical');
export const PREVIEW = path.join(ROOT, 'Claude outputs', 'historical', 'preview');

const NE = path.join(ROOT, 'tools', '.cache', 'natural-earth', 'ne_10m_admin_0_map_units.geojson');
const NE_URL = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_map_units.geojson';
const NE_SHA256 = '57da82be755f4afccd8f3b14251bb2752f5df1395f47d2d86f817470c4a48862';

export const arg = k => { const i = process.argv.indexOf('--' + k); return i < 0 ? null : process.argv[i + 1]; };

export function naturalEarth(file = NE) {
  let buf = fs.existsSync(file) ? fs.readFileSync(file) : null;
  if (!buf) {
    console.log('Natural Earth 5.1.2 is not in tools/.cache, downloading …');
    buf = execFileSync('curl', ['-fsSL', NE_URL], { maxBuffer: 64 * 1024 * 1024 }); // like coast.mjs and hydro.mjs: curl knows the proxy
  }
  if (crypto.createHash('sha256').update(buf).digest('hex') !== NE_SHA256) throw new Error(`${path.basename(file)}: это не зафиксированная версия Natural Earth 5.1.2`);
  if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, buf); }
  return buf.toString('utf8');
}
