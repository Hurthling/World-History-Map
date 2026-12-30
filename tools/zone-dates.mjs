// =============================================================================
// zone-dates.mjs — the "reverse check" of a chat (step 3, CLAUDE.md item 24):
// which zones (each separate piece of a zone) of a built map have no dated site
// "on date" or "fork ±1000" inside or within --km of their edge. Dates: tools/c14.mjs
// (p3k14c + NERD + China + Arch14CZ + the date inventory + MedAfriCarbon + local bases, items С-21, С-22, С-24, С-45, С-47, С-49, С-50). Only reports.
//
//   node tools/zone-dates.mjs --year -5000 --box W,S,E,N [--km 25] [--all]
//
// --all also lists the pieces that are held (with the number of sites and where
// their dates come from). A big piece held by one site in a corner counts as held:
// the check finds empty zones, not empty corners — read the "Контур" record for those.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as tj from 'topojson-client';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const a = process.argv.slice(2), opt = {};
for (let i = 0; i < a.length; i++) if (a[i].startsWith('--')) { const n = a[i + 1]; if (n === undefined || n.startsWith('--') && !/^--?\d/.test(n)) opt[a[i].slice(2)] = true; else { opt[a[i].slice(2)] = n; i++; } }
if (!opt.year || !opt.box) { console.log('Usage: node tools/zone-dates.mjs --year -5000 --box W,S,E,N [--km 25] [--all]'); process.exit(1); }
const R = Number(opt.km ?? 25), box = String(opt.box).split(',').map(Number);
const km = (a, b, c, d) => { const r = Math.PI / 180; const h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const inR = (x, y, r) => { let i = false; for (let p = 0, q = r.length - 1; p < r.length; q = p++) { const [xi, yi] = r[p], [xj, yj] = r[q]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) i = !i; } return i; };
const inP = (x, y, p) => inR(x, y, p[0]) && !p.slice(1).some(h => inR(x, y, h));

const t = JSON.parse(fs.readFileSync(path.join(ROOT, `data/borders/world_${opt.year}.json`), 'utf8'));
const F = tj.feature(t, t.objects.borders).features.filter(f => f.properties.NAME && f.geometry && f.properties.KIND !== 'uninhabited');
const polys = g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
const PIECES = [];
for (const f of F) polys(f.geometry).forEach((p, i, P) => {
  const ring = p[0], xs = ring.map(q => q[0]), ys = ring.map(q => q[1]);
  const bb = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  if (!(bb[2] < box[0] || bb[0] > box[2] || bb[3] < box[1] || bb[1] > box[3])) PIECES.push({ f, p, i, n: P.length, ring, bb });
});
const qb = [...box];
for (const { bb } of PIECES) { qb[0] = Math.min(qb[0], bb[0]); qb[1] = Math.min(qb[1], bb[1]); qb[2] = Math.max(qb[2], bb[2]); qb[3] = Math.max(qb[3], bb[3]); }
// dated sites of the box (a margin of --km around it)
const d = R / 100 + 0.3;
const out = execFileSync('node', [path.join(ROOT, 'tools/c14.mjs'), '--year', opt.year, '--box', [qb[0] - d, qb[1] - d, qb[2] + d, qb[3] + d].join(','), '--brief'], { encoding: 'utf8', maxBuffer: 1 << 28 });
const sites = [];
for (const line of out.split('\n')) {
  const m = line.match(/^## (.*) — (-?[\d.]+), (-?[\d.]+) — \*\*(.+?)\*\*(.*)$/);
  if (m && /на дату|вилка/.test(m[4])) {
    const o = (m[5].match(/даты: (.*)$/) || [, 'p3k14c'])[1].replace(/ \d+(?=,|$)/g, '');
    sites.push({ name: m[1], lat: +m[2], lon: +m[3], v: m[4], o });
  }
}

const empty = [], held = [];
for (const { f, p, i, n, ring, bb } of PIECES) {
  const label = f.properties.NAME + (f.properties.AREA ? ' :: ' + f.properties.AREA : '');
  {
    const cx = (bb[0] + bb[2]) / 2, cy = (bb[1] + bb[3]) / 2;
    let A = 0; for (let k = 0, j = ring.length - 1; k < ring.length; j = k++) A += (ring[j][0] - ring[k][0]) * (ring[j][1] + ring[k][1]);
    const area = Math.abs(A / 2) * 111.32 * 111.32 * Math.cos(cy * Math.PI / 180);
    const step = Math.max(1, Math.floor(ring.length / 400));
    const near = sites.filter(s => s.lon >= bb[0] - d && s.lon <= bb[2] + d && s.lat >= bb[1] - d && s.lat <= bb[3] + d &&
      (inP(s.lon, s.lat, p) || ring.some((q, k) => k % step === 0 && km(s.lat, s.lon, q[1], q[0]) <= R)));
    const piece = `${label}${n > 1 ? ` — кусок ${i + 1} из ${n}` : ''} (≈ ${Math.round(area).toLocaleString('ru-RU')} км², центр ${cy.toFixed(2)}, ${cx.toFixed(2)})`;
    if (!near.length) {
      let b = 1e9, bn = '—'; for (const s of sites) { const dd = km(cy, cx, s.lat, s.lon); if (dd < b) { b = dd; bn = s.name; } }
      empty.push({ area, line: `${piece} — ближайшая датированная стоянка: ${bn === '—' ? 'нет' : Math.round(b) + ' км, ' + bn}` });
    } else held.push(`${piece} — стоянок: ${near.length} (${[...new Set(near.flatMap(s => s.o.split(', ')))].join(', ')})`);
  }
}
console.log(`# Обратная проверка: карта ${opt.year}, прямоугольник ${opt.box}, ±${R} км; стоянок «на дату / вилка»: ${sites.length}`);
console.log(`\n## Без дат «на дату / вилка» (${empty.length}), по убыванию площади`);
for (const e of empty.sort((x, y) => y.area - x.area)) console.log('- ' + e.line);
if (opt.all) { console.log(`\n## С датами (${held.length})`); for (const h of held) console.log('- ' + h); }
