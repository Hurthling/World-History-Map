// Random histories with a known answer: node test-random.mjs [count] [seed]
// A small world of cells is played forward year by year; then the builder gets only today's map,
// events and outlines, and must restore every year, the area of every event and the first map of
// every change — with one period and with several.
import mapshaper from 'mapshaper';
import * as topojson from 'topojson-client';
import { buildHistory } from './history.mjs';
import { createFinder } from './shown.mjs';
import { areaKm2 } from './area.mjs';
import { obj } from './geometry.mjs';
const COUNT = Number(process.argv[2] || 40); let seed = Number(process.argv[3] || 1);
const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647, int = n => Math.floor(rnd() * n), pick = a => a[int(a.length)];
const W = 12, H = 8, NP = 7, LO = 1999, HI = 2026, SPLITS = [[[HI, LO]], [[HI, 2012], [2012, LO]], [[HI, 2018], [2018, 2009], [2009, 2004], [2004, LO]]];
const cells = Array.from({ length: W * H }, (_, i) => ({ x: i % W, y: 40 + Math.floor(i / W) }));
const cellGeo = ({ x, y }) => ({ type: 'Polygon', coordinates: [[[x, y], [x, y + 1], [x + 1, y + 1], [x + 1, y], [x, y]]] });
const km = cells.map(c => areaKm2(cellGeo(c)));
async function outlines(groups) {            // { id: [cells] } → { id: geometry }
  const fc = { type: 'FeatureCollection', features: Object.entries(groups).flatMap(([id, cs]) => cs.map(i => ({ type: 'Feature', properties: { id }, geometry: cellGeo(cells[i]) }))) };
  const out = {}; if (!fc.features.length) return out;
  // each outline separately: outlines overlap one another
  const r = await mapshaper.applyCommands('-i a.json -split id -dissolve2 target=* -o format=geojson geojson-type=FeatureCollection', { 'a.json': fc });
  for (const [f, v] of Object.entries(r)) out[f.replace('.json', '')] = JSON.parse(v.toString()).features?.[0]?.geometry ?? null;
  return out;
}
let checks = 0; const fails = [], fail = (n, s) => { if (fails.length < 12) fails.push(`история ${n}: ${s}`); };
for (let n = 1; n <= COUNT; n++) {
  // --- play forward ---------------------------------------------------------------------
  const P = Array.from({ length: NP }, (_, i) => 'p' + i), start = cells.map(c => P[Math.floor(c.x / 4) + 3 * Math.floor((c.y - 40) / 4)] ?? 'p0');
  const states = P.map(p => ({ polity: p, from: -Infinity, independent: true, power: p, type: 'государство' })), events = [], changes = [];
  for (const y of [2003, 2007, 2008, 2013, 2019, 2021]) if (rnd() < 0.7) {       // one change of power a year
    const p = pick(P), rows = states.filter(s => s.polity === p), cur = rows[rows.length - 1], under = states.some(s => s.power === p && s.polity !== p);
    const q = pick(P.filter(x => x !== p && !states.some(s => s.polity === x && s.power !== x))); if (under || !q) continue;
    const id = 'S' + y; events.push({ id, year: y });
    states.push(cur.power === p ? { polity: p, from: y, independent: false, power: q, type: 'владение', event: id } : { polity: p, from: y, independent: true, power: p, type: 'государство', event: id });
  }
  const plan = Array.from({ length: 14 }, () => 2000 + int(26)).sort((a, b) => a - b); let holder = [...start]; const log = [];
  plan.forEach((year, e) => { let used = false; for (let k = 0; k <= int(3); k++) {
    const from = pick(holder), to = pick(P.filter(p => p !== from)), x0 = int(W), y0 = int(H), w = 1 + int(5), h = 1 + int(5);
    const set = cells.map((c, i) => i).filter(i => holder[i] === from && cells[i].x >= x0 && cells[i].x < x0 + w && cells[i].y - 40 >= y0 && cells[i].y - 40 < y0 + h); if (!set.length) continue;
    const all = !holder.includes(to) && rnd() < 0.7; used = true;
    const c = { id: 'C' + changes.length, event: 'E' + e, year, order: changes.length + 1, from, to, shape: all ? 'всё' : 's' + changes.length };
    changes.push(c); log.push({ c, set }); set.forEach(i => { holder[i] = to; });
  } if (used) events.push({ id: 'E' + e, year }); });
  // units of "Natural Earth": today's holders, cut so that one change is made of whole units
  const special = pick(log), inS = new Set(special?.set), unitOf = holder.map((h, i) => h + (inS.has(i) ? 'x' : 'o')), base = Object.fromEntries(unitOf.map((u, i) => [u, holder[i]]));
  if (special && special.c.shape !== 'всё') { special.c.units = new Set([...inS].map(i => unitOf[i])); special.c.shape = 'NE:' + [...special.c.units].join('+'); }
  const uGeo = await outlines(Object.fromEntries([...new Set(unitOf)].map(u => [u, cells.map((_, i) => i).filter(i => unitOf[i] === u)])));
  const sGeo = await outlines(Object.fromEntries(log.filter(l => /^s/.test(l.c.shape)).map(l => [l.c.shape, l.set])));
  const feat = u => ({ type: 'Feature', properties: { GU_A3: u }, geometry: uGeo[u] }), ne = JSON.stringify({ type: 'FeatureCollection', features: Object.keys(uGeo).map(feat) });
  // --- the truth, by cells ------------------------------------------------------------------
  const at = (i, y) => { let h = start[i]; for (const l of log) if (l.c.year <= y && l.set.includes(i)) h = l.c.to; return h; };
  const st = (p, y) => states.filter(s => s.polity === p && s.from <= y).pop(), pow = (p, y) => { const s = st(p, y); return s.power === p ? p : pow(s.power, y); };
  const area = y => { const m = {}; cells.forEach((_, i) => {
    const seq = [[null, pow(at(i, y - 1), y - 1)], ['S' + y, pow(at(i, y - 1), y)]]; for (const l of log) if (l.c.year === y && l.set.includes(i)) seq.push([l.c.event, pow(l.c.to, y)]);
    const end = seq[seq.length - 1][1]; if (seq[0][1] === end) return; let k = seq.length - 1; while (seq[k - 1][1] === end) k--; m[seq[k][0]] = (m[seq[k][0]] || 0) + km[i]; }); return m; };
  const yearsList = [LO, ...Array.from({ length: 5 }, () => 2000 + int(25)), HI].sort((a, b) => a - b).filter((y, i, a) => y !== a[i - 1]);
  const first = l => { const m = yearsList.find(y => y >= l.c.year), b = [...yearsList].reverse().find(y => y < l.c.year); return l.set.some(i => { const last = log.filter(x => x.set.includes(i) && x.c.year <= m).pop(); return last === l && at(i, b) !== at(i, m); }) ? m : null; };
  // --- the builder ------------------------------------------------------------------------------
  for (const periods of SPLITS) {
    const tag = `периодов ${periods.length}`, parts = await buildHistory({ ne, periods, getShape: id => sGeo[id], neUnit: feat, data: { base, states, events, changes, fixes: [] } });
    const errs = parts.flatMap(p => p.world.errors); checks++; if (errs.length) { fail(n, `${tag}: ${errs[0]}`); continue; }
    const find = createFinder(parts);
    for (const p of parts) {
      const g = topojson.feature(p.topo, obj(p.topo)).features.map(f => f.geometry);
      const inside = (pt, geo) => (geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates).some(r => r.reduce((s, ring) => s !== ring.reduce((t, q, i) => { const o = ring[i ? i - 1 : ring.length - 1]; return (q[1] > pt[1]) !== (o[1] > pt[1]) && pt[0] < (o[0] - q[0]) * (pt[1] - q[1]) / (o[1] - q[1]) + q[0] ? !t : t; }, false), false));
      const where = cells.map(c => g.findIndex(x => inside([c.x + 0.503, c.y + 0.497], x)));
      for (let y = p.lo; y <= p.hi; y++) {
        checks++; const bad = cells.findIndex((_, i) => p.world.holderAt(where[i], y) !== at(i, y)); if (bad >= 0) fail(n, `${tag}, ${y}: клетка ${bad} у ${p.world.holderAt(where[bad], y)}, а должна у ${at(bad, y)}`);
        if (y === p.lo) continue; checks++;
        const a = Object.fromEntries(p.world.decide(y).byEvent), b = area(y); for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (Math.abs((a[k] || 0) - (b[k] || 0)) > 1) fail(n, `${tag}, ${y}, ${k}: площадь ${Math.round(a[k] || 0)}, а должна ${Math.round(b[k] || 0)}`);
      }
      for (const c of p.world.changes) { checks++; const l = log.find(x => x.c.id === c.id), r = (await find(c, p, yearsList)).map; if (r !== first(l)) fail(n, `${tag}, ${c.id}: первая карта ${r}, а должна ${first(l)}`); }
    }
  }
}
console.log(`историй ${COUNT}, сверок ${checks}, расхождений ${fails.length}`); fails.forEach(f => console.log('  ' + f)); process.exit(fails.length ? 1 : 0);
