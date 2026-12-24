// =============================================================================
// shown.mjs — the first map that shows a change, also across the border of two periods.
// Each period is cut on its own, so when the maps before and after the change lie in other
// periods, the land of the change is cut again by the parcels of those periods. Every piece
// then has one history and is represented by an inner point.
// =============================================================================
import mapshaper from 'mapshaper';
import * as topojson from 'topojson-client';
import { obj } from './geometry.mjs';
const polys = g => !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const inRing = ([x, y], r) => { let s = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) s = !s; return s; };
const contains = (pt, g) => polys(g).some(rings => inRing(pt, rings[0]) && !rings.slice(1).some(h => inRing(pt, h)));
// Middle of the widest stretch of a horizontal line through the shape
function innerPoint(g) {
  let best = null, w = -1;
  for (const rings of polys(g)) {
    const ys = rings[0].map(p => p[1]), lo = Math.min(...ys), hi = Math.max(...ys);
    for (const f of [0.5, 0.31, 0.69]) {
      const y = lo + (hi - lo) * f, xs = [];
      for (const r of rings) for (let i = 1; i < r.length; i++) if ((r[i][1] > y) !== (r[i - 1][1] > y)) xs.push(r[i - 1][0] + (y - r[i - 1][1]) * (r[i][0] - r[i - 1][0]) / (r[i][1] - r[i - 1][1]));
      xs.sort((a, b) => a - b);
      for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] - xs[i] > w) { w = xs[i + 1] - xs[i]; best = [(xs[i] + xs[i + 1]) / 2, y]; }
    }
  }
  return best;
}
export function createFinder(parts) {        // parts: from today back, as buildHistory returns
  const geo = new Map(), box = new Map();
  const shapes = p => geo.get(p) || geo.set(p, topojson.feature(p.topo, obj(p.topo)).features.map(f => f.geometry)).get(p);
  const boxes = p => box.get(p) || box.set(p, shapes(p).map(g => { let a = [1e9, 1e9, -1e9, -1e9]; for (const r of polys(g)) for (const [x, y] of r[0]) a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; return a; })).get(p);
  const at = (p, pt) => boxes(p).findIndex((b, i) => pt[0] >= b[0] && pt[0] <= b[2] && pt[1] >= b[1] && pt[1] <= b[3] && contains(pt, shapes(p)[i]));
  const partOf = y => parts.find((p, n) => (y > p.lo || n === parts.length - 1) && y <= p.hi) || parts[0];
  const holder = (pt, y) => { const p = partOf(y), i = at(p, pt); return i < 0 ? null : p.world.holderAt(i, y); };
  async function points(part, ids, others) {
    const own = ids.map(i => shapes(part)[i]);
    if (!others.length) return own.map(innerPoint).filter(Boolean);
    const b = ids.map(i => boxes(part)[i]).reduce((a, x) => [Math.min(a[0], x[0]), Math.min(a[1], x[1]), Math.max(a[2], x[2]), Math.max(a[3], x[3])]);
    const near = others.flatMap(p => shapes(p).filter((_, i) => { const x = boxes(p)[i]; return x[0] <= b[2] && x[2] >= b[0] && x[1] <= b[3] && x[3] >= b[1]; }));
    const fc = { type: 'FeatureCollection', features: [...own.map(g => [g, 1]), ...near.map(g => [g, 0])].map(([geometry, q]) => ({ type: 'Feature', properties: { q }, geometry })) };
    const r = await mapshaper.applyCommands('-i a.json snap -mosaic calc="q=max(q)" -filter "q==1" -o format=geojson geojson-type=FeatureCollection o.json', { 'a.json': fc });
    return JSON.parse(r['o.json'].toString()).features.map(f => innerPoint(f.geometry)).filter(Boolean);
  }
  return async function firstShown(c, part, years) {
    const m = years.find(y => y >= c.year), before = [...years].reverse().find(y => y < c.year);
    if (m == null) return { map: null, why: 'нет более поздней карты' };
    const from = before ?? c.year - 1, others = parts.filter(p => p !== part && p.hi >= from && p.lo < m);
    const pts = await points(part, part.world.parcelsOf(c.id), others);
    const live = pts.filter(pt => {
      for (const p of parts) { if (p.lo >= m) continue; const i = at(p, pt); if (i < 0) continue; const h = p.world.changesAt(i).find(d => d.year <= m); if (h) return h.id === c.id; }
      return false;
    });
    if (!live.length) return { map: null, why: `к карте ${m} года отменено или изменено` };
    const pairs = live.map(pt => [before == null ? c.from : holder(pt, before), holder(pt, m), before ?? c.year - 1]);
    const w = part.world;
    if (pairs.every(([a, b]) => a === b)) return { map: null, why: `на картах ${before} и ${m} годов положение одинаковое` };
    if (pairs.every(([a, b, y]) => w.shownAt(a, y) === w.shownAt(b, m))) return { map: null, why: 'внутри общего контура' };
    return { map: m, why: '' };
  };
}
