// c14-outside.mjs — helper for the "base vs zones" check (owner 02.11). Not part of the site.
// Lists radiocarbon sites (tools/c14.mjs: p3k14c + NERD + China + Arch14CZ + the date inventory + MedAfriCarbon + local bases, items С-21, С-22, С-24, С-45, С-47, С-49, С-50; the site line
// ends with "даты: p3k14c N, NERD N, China N, Arch14CZ N, опись N, 14SEA N" when not all dates are p3k14c) that are "on date" or "fork ±1000" for a map year
// but lie outside every named zone of the built map data/borders/world_<year>.json.
// Run from the project root:  node tools/c14-outside.mjs -8000 -170,-60,-30,75
// (box: W,S,E,N). Prints: lat,lon · site · verdict · nearest zone (km). Base coordinates are sometimes the
// centre of a district or province — check every point against its source before writing a queue item.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import * as tj from 'topojson-client';
const [year, box] = process.argv.slice(2);
if (!year || !box) { console.log('Usage: node tools/c14-outside.mjs <year> W,S,E,N'); process.exit(1); }
const out = execFileSync('node', ['tools/c14.mjs', '--year', year, '--box', box, '--brief'], { encoding: 'utf8', maxBuffer: 1 << 28 });
const sites = [];
for (const line of out.split('\n')) {
  const m = line.match(/^## (.*) — (-?[\d.]+), (-?[\d.]+) — (.*)$/);
  if (m && /на дату|вилка/.test(m[4])) sites.push({ name: m[1], lat: +m[2], lon: +m[3], v: m[4].replace(/\*\*/g, '') });
}
const t = JSON.parse(fs.readFileSync(`data/borders/world_${year}.json`, 'utf8'));
const F = tj.feature(t, t.objects.borders).features.filter(f => f.properties.NAME && f.geometry);
const polys = g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
const inR = (x, y, r) => { let i = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [xi, yi] = r[a], [xj, yj] = r[b]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) i = !i; } return i; };
const km = (a, b, c, d) => { const r = Math.PI / 180; const h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
let n = 0;
for (const s of sites) {
  if (F.some(f => polys(f.geometry).some(p => inR(s.lon, s.lat, p[0])))) continue;
  let best = 1e9, bn = '';
  for (const f of F) for (const p of polys(f.geometry)) for (const q of p[0]) { const d = km(s.lat, s.lon, q[1], q[0]); if (d < best) { best = d; bn = f.properties.NAME; } }
  console.log(`${s.lat},${s.lon}\t${s.name}\t${s.v}\t[${Math.round(best)} км: ${bn}]`); n++;
}
console.log(`# ${sites.length} sites on date / fork in the box, ${n} outside named zones`);
