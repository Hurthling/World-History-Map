// =============================================================================
// clip.mjs — turns a roughly drawn outline into the exact one for changes.tsv.
//   node tools/historical/clip.mjs --pkg <package> --raw <package>/raw/<name>.geojson --holder <ID> --year <Y> --out <package>/shapes/<name>.geojson
// Keeps only the land that <ID> holds on 31 December of <Y>. Working back in time, take the
// receiver of the land and the year of the change. The rough file is kept in raw/ of the package.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { loadTables, toEngine } from './tables.mjs';
import { readShapes, joinParcels } from './geometry.mjs';
import { buildHistory } from './history.mjs';
import * as topojson from 'topojson-client';
import { REG, arg, naturalEarth } from './paths.mjs';
const reg = arg('reg') || REG, neText = naturalEarth(), unit = new Map(JSON.parse(neText).features.map(f => [f.properties.GU_A3, f]));
for (const k of ['raw', 'holder', 'year', 'out']) if (!arg(k)) { console.error(`СТОП: не задано --${k}`); process.exit(1); }
const { t, errors } = loadTables(reg, arg('pkg'));
if (errors.length) { console.error('СТОП:\n' + errors.join('\n')); process.exit(1); }
const data = toEngine(t, unit), Y = Number(arg('year')), who = arg('holder');
// only what is later than Y matters; the rough outline cuts the land as an extra change of that year
data.events = [...data.events, { id: '_', year: Y }];
data.changes = [...data.changes.filter(c => (c.year ?? data.events.find(e => e.id === c.event)?.year) > Y), { id: '_', event: '_', year: Y, order: 0, from: '_', to: '*', shape: '_raw' }];
const raw = JSON.parse(fs.readFileSync(arg('raw'), 'utf8'));
const r = await buildHistory({ ne: neText, data, periods: [[9999, Y - 1]], getShape: id => id === '_raw' ? raw : readShapes([reg, arg('pkg')], [id])[0].geojson, neUnit: u => unit.get(u) });
const w = r[0].world, inside = r[0].parcels.map(p => p.shapes.has('_raw')), h = w.holdersAt(Y), km = {};
inside.forEach((x, i) => { if (x) km[h[i]] = (km[h[i]] || 0) + r[0].parcels[i].km2; });
if (!km[who]) { console.error(`СТОП: внутри контура у «${who}» в ${Y} году нет земли. Там: ${Object.entries(km).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ')}`); process.exit(1); }
const topo = await joinParcels(r[0].topo, i => inside[i] && h[i] === who ? 'x' : null, () => ({}), 'shape', true);
fs.mkdirSync(path.dirname(arg('out')), { recursive: true });
fs.writeFileSync(arg('out'), JSON.stringify(topojson.feature(topo, topo.objects.shape)));
console.log(`${who}, ${Y}: взято ${km[who].toFixed(1)} км²; отрезано: ${Object.entries(km).filter(([k]) => k !== who).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') || 'ничего (кроме моря)'}`);
