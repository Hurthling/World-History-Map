// =============================================================================
// history.mjs — cuts the world period by period, from today back.
//
// The base of a period is the restored map of its late edge: full precision, all parcels
// of one polity joined. Only outlines of this period cut it, so the number of parcels does
// not grow with the depth of history. Events and outlines are the only real data; the cut
// periods are a cache (cacheDir): its key covers the base map, outlines and changes of the
// period, so a correction rebuilds exactly the periods whose base really changed.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { cutParcels, joinParcels, obj } from './geometry.mjs';
import { createWorld } from './engine.mjs';

const sha = x => crypto.createHash('sha1').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex');
const here = path.dirname(fileURLToPath(import.meta.url));
const CODE = sha(['geometry.mjs', 'area.mjs', 'engine.mjs', 'history.mjs'].map(f => fs.readFileSync(path.join(here, f), 'utf8')).join(''));
const vertices = topo => topo.arcs.reduce((s, a) => s + a.length, 0);

// data — from toEngine(); periods — [[late, early], …] from today back; getShape(id) → GeoJSON;
// neUnit(code) → GeoJSON feature of a Natural Earth unit
export async function buildHistory({ ne, data, periods, getShape, neUnit, cacheDir, log = () => {} }) {
  const result = [];
  const evYear = new Map(data.events.map(e => [e.id, e.year]));
  let base = { text: ne, field: 'GU_A3' };          // first period: units of Natural Earth
  let baseHash = sha(ne);
  for (const [n, [hi, lo]] of periods.entries()) {
    const t0 = Date.now(), first = n === 0;
    const changes = data.changes.filter(c => { const y = c.year ?? evYear.get(c.event); return y > lo && y <= hi; });
    const fixes = first ? data.fixes : [];
    // Preview of changes waiting for confirmation: today's base does not have them yet, so they are
    // laid over it first (any period: the base is cut only here) and then undone like the others
    const ahead = first ? data.changes.filter(c => c.pending).sort((a, b) => (a.year ?? evYear.get(a.event)) - (b.year ?? evYear.get(b.event)) || (a.order || 0) - (b.order || 0)) : [];
    const need = new Set([...changes, ...fixes, ...ahead].map(c => c.shape).filter(s => s && s !== 'всё'));
    // In later-cut (older) periods today's units are joined: an outline "NE:…" becomes a cut
    const shapes = [...need].filter(s => !(first && s.startsWith('NE:'))).map(id => ({
      id: sha(id).slice(0, 10), name: id,
      geojson: id.startsWith('NE:') ? { type: 'FeatureCollection', features: id.slice(3).split('+').map(u => neUnit(u.trim())) } : getShape(id),
    }));
    const key = sha([CODE, baseHash, shapes, changes.map(c => [c.id, c.year ?? evYear.get(c.event), c.order, c.from, c.to, c.shape]), fixes.map(f => [f.from, f.to, f.shape]), first ? data.base : 0, ahead.map(c => [c.from, c.to, c.shape])]);
    const file = cacheDir && path.join(cacheDir, `${hi}_${lo}.json`);
    let cut = null, reused = false;
    if (file && fs.existsSync(file)) { const c = JSON.parse(fs.readFileSync(file, 'utf8')); if (c.key === key) { cut = c; reused = true; } }
    if (!cut) {
      const r = await cutParcels(base.text, base.field, shapes);
      const name = new Map(shapes.map(s => [s.id, s.name]));
      cut = { key, topo: r.topo, overlaps: [...r.overlaps], parcels: r.parcels.map(p => ({ ...p, shapes: p.shapes.map(s => name.get(s)) })) };
    }
    const parcels = cut.parcels.map(p => ({ id: p.id, km2: p.km2, unit: first ? p.unit : null, holder: first ? undefined : p.unit, shapes: new Set(p.shapes) }));
    const fixErrors = [];
    for (const f of fixes) for (const p of parcels) {
      if (!(f.units ? f.units.has(p.unit) : p.shapes.has(f.shape))) continue;
      const now = p.holder ?? data.base[p.unit];
      if (now === f.from) p.holder = f.to; else if (now !== f.to) fixErrors.push(`${f.id}: участок ${p.km2.toFixed(1)} км² у «${now}», а не у «${f.from}»`);
    }
    for (const c of ahead) for (const p of parcels) if ((c.units ? c.units.has(p.unit) : p.shapes.has(c.shape)) && (p.holder ?? data.base[p.unit]) === c.from) p.holder = c.to;
    // Older periods have no units, so "NE:…" is matched as an outline
    const world = createWorld({ parcels, base: data.base, states: data.states, events: data.events, changes: first ? changes : changes.map(({ units, ...c }) => c) });
    world.errors.push(...fixErrors);
    // Map of the early edge = base of the next period
    if (!cut.edge && n < periods.length - 1) {
      const holders = world.holdersAt(lo);
      cut.edge = await joinParcels(cut.topo, i => holders[i], k => ({ unit: k }), 'borders', true);
      cut.edgeHash = sha(cut.edge);
    }
    if (file && (!reused || cut.edge)) { fs.mkdirSync(cacheDir, { recursive: true }); if (!reused) fs.writeFileSync(file, JSON.stringify(cut)); }
    const stats = { period: `${hi}–${lo}`, changes: changes.length, parcels: parcels.length, vertices: vertices(cut.topo), cutMs: Date.now() - t0, reused, memMB: Math.round(process.memoryUsage().rss / 1048576), cacheMB: file ? +(fs.statSync(file).size / 1048576).toFixed(1) : null };
    log(stats);
    result.push({ hi, lo, topo: cut.topo, parcels, world, overlaps: cut.overlaps, stats });
    if (cut.edge) { base = { text: JSON.stringify(cut.edge), field: 'unit' }; baseHash = cut.edgeHash; }
  }
  return result;
}
export { obj };
