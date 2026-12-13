// start-chat-geo.mjs — geography helper for tools/start-chat.py (item С-25 п. 1, owner 12.12.2026).
// Not part of the site. Reads a JSON request (file given as the only argument), prints a JSON answer.
// Request: { grid: "<path of the part-of-world grid module, from the project root>", subs: [9, 10],
//            part: "Азия" (optional: count a point only if the module's part(p) says so),
//            boxes: {"9": [W, S, E, N], …} (optional, speed only: points outside the chat's boxes are 0),
//            points: [[lat, lon], …],                      -> answer.points: [subregion number, …]
//            maps: [-5000, -6000],                         -> answer.maps[year]: named zones touching subs
//            outside: "<c14-outside list>", year: -5000 }  -> answer.outside: its points in subs
// The grid module must export sub([lon, lat]) -> subregion number (0 = none); keep it fast
// (a bounding-box prefilter before d3.geoContains, as in Claude outputs/as-5000/sub-as.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import * as tj from 'topojson-client';
import { polygonCentroid, polygonArea } from 'd3-polygon';

const polys = g => g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const req = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const grid = await import(pathToFileURL(path.join(ROOT, req.grid)).href);
const want = new Set(req.subs);
const boxes = req.boxes ? req.subs.map(s => req.boxes[s]).filter(Boolean) : null;
const inBoxes = ([lon, lat]) => !boxes || boxes.some(b => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]);
const sub = p => !inBoxes(p) ? 0 : (req.part && grid.part && grid.part(p) !== req.part) ? 0 : grid.sub(p);
const fbox = g => { let w = 180, so = 90, e = -180, n = -90;
  for (const p of polys(g)) for (const [x, y] of p[0]) { if (x < w) w = x; if (x > e) e = x; if (y < so) so = y; if (y > n) n = y; }
  return [w, so, e, n]; };
const touchesBoxes = g => { if (!boxes) return true; const f = fbox(g);
  return boxes.some(b => f[0] <= b[2] && f[2] >= b[0] && f[1] <= b[3] && f[3] >= b[1]); };
const ans = {};

if (req.points) ans.points = req.points.map(([lat, lon]) => sub([lon, lat]));

const inR = (x, y, r) => { let i = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [xi, yi] = r[a], [xj, yj] = r[b]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) i = !i; } return i; };
const features = year => {
  const f = path.join(ROOT, 'data', 'borders', `world_${year}.json`);
  if (!fs.existsSync(f)) return null;
  const t = JSON.parse(fs.readFileSync(f, 'utf8'));
  return tj.feature(t, t.objects.borders).features.filter(x => x.properties.NAME && x.geometry);
};
const isNoData = p => p.KIND === 'nodata' || /^(No data|Нет данных)/.test(p.NAME);

// A zone "touches" a subregion if the centroid of one of its largest polygons or one of ≈ 32 sampled outer-ring
// vertices falls in it (small islands of a big zone are not sampled). Counts give a rough share (which subregion holds most of the zone).
if (req.maps) {
  ans.maps = {};
  for (const year of req.maps) {
    const F = features(year);
    if (!F) { ans.maps[year] = null; continue; }
    const out = [];
    for (const f of F) {
      if (isNoData(f.properties) || !touchesBoxes(f.geometry)) continue;
      const cnt = {}; let all = 0;
      // the largest polygons holding 97 % of the area (at most 8), ≈ 32 points shared by area
      const ps = polys(f.geometry).map(p => [p[0], Math.abs(polygonArea(p[0]))]).sort((x, y) => y[1] - x[1]);
      const tot = ps.reduce((s, p) => s + p[1], 0) || 1;
      let acc = 0;
      for (const [ring, ar] of ps.slice(0, 8)) {
        const k = Math.max(3, Math.round(32 * ar / tot)), step = Math.max(1, Math.floor(ring.length / k));
        const pts = [polygonCentroid(ring)];
        for (let i = 0; i < ring.length; i += step) pts.push(ring[i]);
        for (const q of pts) { const s = sub(q); all++; if (want.has(s)) cnt[s] = (cnt[s] || 0) + 1; }
        acc += ar; if (acc / tot >= 0.97) break;
      }
      if (Object.keys(cnt).length) {
        let best = null, ba = -1;
        for (const p of polys(f.geometry)) { const a = Math.abs(polygonArea(p[0])); if (a > ba) { ba = a; best = p[0]; } }
        const c = best ? polygonCentroid(best) : null;
        const { NAME, AREA, GROUP, PARTOF, SUBJECTO } = f.properties;
        out.push({ NAME, AREA: AREA || '', GROUP: GROUP || '', PARTOF: PARTOF || '', SUBJECTO: SUBJECTO || '',
          subs: cnt, share: Math.round(100 * Object.values(cnt).reduce((a, b) => a + b, 0) / all),
          centre: c ? [+c[1].toFixed(2), +c[0].toFixed(2)] : null });
      }
    }
    ans.maps[year] = out;
  }
}

// Ready "outside zones" list of the part-of-world prep (output of Claude outputs/c14-outside.mjs, a leading
// "A<n>\t" allowed): not recomputed, only sorted into subregions and checked against the current map.
if (req.outside) {
  const F = (features(req.year) || []).filter(f => !isNoData(f.properties));
  const out = [];
  for (const line of fs.readFileSync(path.join(ROOT, req.outside), 'utf8').split('\n')) {
    const m = line.match(/^(?:A\d+\t)?(-?[\d.]+),(-?[\d.]+)\t([^\t]*)\t([^\t]*)\t?(.*)$/);
    if (!m) continue;
    const lat = +m[1], lon = +m[2], s = sub([lon, lat]);
    if (!want.has(s)) continue;
    const now = F.filter(f => polys(f.geometry).some(p => inR(lon, lat, p[0]) && !p.slice(1).some(h => inR(lon, lat, h))))
      .map(f => f.properties.NAME);
    out.push({ sub: s, lat, lon, name: m[3], verdict: m[4], near: m[5], now });
  }
  ans.outside = out;
}

process.stdout.write(JSON.stringify(ans));
