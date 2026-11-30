// =============================================================================
// pick-colors.mjs — standard colour picking for the culture zones of a package
// (С-17, 30.11.2026; grown out of Claude outputs/run-apply52/opt52.mjs).
//
// Run from the project root AFTER a build (it reads data/borders/world_<year>.json
// of the reviewed maps, corrections/reviewed.json → "years"):
//
//   node tools/pick-colors.mjs --keys "Zone A;Zone B" [--fix "Zone C=3;Zone D=22"] [--write]
//   node tools/pick-colors.mjs --log "Claude outputs/build-local/build-….log" --map -5000 [--write]
//   node tools/pick-colors.mjs --list-hash          (only lists the hash-coloured keys per map)
//
// Input
//   --keys "A;B"    colour keys that need a colour (key = GROUP of the zone, else its NAME —
//                   as in corrections/colors.json): the new and renamed zones of the package;
//   --log FILE      also take the keys from the "hash colour: …" lines of a build log
//                   (with --map Y: only those of map Y; the build prints them per map);
//   --fix "A=3;B=5" keys fixed by the owner's decision (or by a set rule): they get this
//                   colour and are not moved; every other key keeps its colour;
//   --no-keep       do not apply rule 6-1 by itself (see below);
//   --current Y,…   maps still being reviewed (default: reviewed.json → "draftNotes");
//                   every other reviewed map is "closed": a pair there may not get worse
//                   than it was (a penalty that grows is all but forbidden), and if the
//                   number of check-colors warnings there still grows, nothing is written;
//   --write         write the result into corrections/colors.json (the "_about" line is
//                   NOT touched: add a sentence there by hand, with a link to the report);
//   --out FILE      report file (default "Claude outputs/pick-colors/pick-<date-time>.txt").
//
// Rule 6-1 (a zone renamed on the next map keeps its colour): for every key given, the
// script looks the zone up in the registry (corrections/zone-maps.tsv → key) and, if the
// same registry key stands on another reviewed map under another name that has a colour in
// colors.json, fixes the key to that colour (unless the break is listed in
// corrections/colour-breaks.tsv). This is printed as "rule 6-1".
//
// Penalties (as in check-colors and opt52): same colour closer than 2000 km: (2000/d)^2,
// +1000 if closer than 1000 km; similar colours (OKLab < 10) closer than 1500 km:
// (1500/d)^2, +300 if closer than 500 km; moving a key that already had a hand colour
// costs LAMBDA (3). Greedy search with 12 restarts, seeded — the same input gives the
// same answer.
//
// Output (screen and report file): proposed colour of every key; the number of
// check-colors warnings per map before and after (on closed maps it must not grow);
// the check-colors warnings (recomputed with the new colours) that involve a key of the
// package — new ones and those that were there before. A new warning with "both sides
// fixed" means the script could not move either side: a queue item for the owner, not a
// decision on the spot.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as tj from 'topojson-client';
import { paletteIndex, MANUAL_PALETTE_SIZE } from '../src/colors.js';
import { checkColors, colorDiff } from './check-colors.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = f => path.join(ROOT, f);

// ---- arguments ------------------------------------------------------------
const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? (args[i + 1] ?? '') : null; };
const has = name => args.includes(name);
const LAMBDA = +(process.env.LAMBDA || 3);
// closed maps: a pair whose penalty grows is (almost) forbidden — "not worse than it was"
const CLOSED_WEIGHT = 10000;
const splitList = s => (s || '').split(';').map(x => x.trim()).filter(Boolean);

const reviewed = JSON.parse(fs.readFileSync(rel('corrections/reviewed.json'), 'utf8'));
const YEARS = (reviewed.years || []).map(String);
const CURRENT = opt('--current') != null
  ? opt('--current').split(',').map(s => s.trim())
  : Object.keys(reviewed.draftNotes || {}).filter(y => YEARS.includes(y));
const colorsFile = rel('corrections/colors.json');
const colorsDoc = JSON.parse(fs.readFileSync(colorsFile, 'utf8'));
const colors = colorsDoc.colors || {};
const index = JSON.parse(fs.readFileSync(rel('data/index.json'), 'utf8'));

// ---- palette --------------------------------------------------------------
const css = fs.readFileSync(rel('src/styles.css'), 'utf8');
const pal = [];
for (const m of css.matchAll(/--polity-(\d+):\s*(#[0-9a-fA-F]{6})/g)) if (pal[m[1]] == null) pal[m[1]] = m[2];
const NP = Math.min(pal.length, MANUAL_PALETTE_SIZE);
const SIM = Array.from({ length: NP }, (_, i) => Array.from({ length: NP }, (_, j) => i !== j && colorDiff(pal[i], pal[j]) < 10));

// ---- maps -----------------------------------------------------------------
const km = (a, b) => { const R = 6371, r = Math.PI / 180, dl = (b[1] - a[1]) * r, dn = (b[0] - a[0]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h))); };
const rings = g => !g ? [] : g.type === 'Polygon' ? [g.coordinates[0]] : g.type === 'MultiPolygon' ? g.coordinates.map(p => p[0]) : [];
// colour key exactly as check-colors.mjs groups zones
const zoneKey = p => p.COLOR != null ? (p.GROUP || p.NAME) : (p.GROUP || p.SUBJECTO || p.NAME);

const TOPO = {}, AREA = {}, Z = {};
for (const yr of YEARS) {
  const file = rel(`data/borders/world_${yr}.json`);
  if (!fs.existsSync(file)) { console.error(`no ${path.relative(ROOT, file)} — build first`); process.exit(1); }
  TOPO[yr] = JSON.parse(fs.readFileSync(file, 'utf8'));
  const entry = (index.years || []).find(e => String(e.year) === yr);
  AREA[yr] = entry?.reviewedArea ? JSON.parse(fs.readFileSync(rel(`data/${entry.reviewedArea}`), 'utf8')) : null;
  const zs = new Map();
  for (const f of tj.feature(TOPO[yr], TOPO[yr].objects.borders).features) {
    const p = f.properties || {};
    if (!p.NAME || p.KIND || p.SPECIES) continue;
    const idx = paletteIndex(p); if (idx == null) continue;
    const key = zoneKey(p);
    const z = zs.get(key) || { key, idx, manual: p.COLOR != null, pts: [] };
    z.pts.push(...rings(f.geometry).flat()); zs.set(key, z);
  }
  for (const z of zs.values()) z.pts = z.pts.filter((_, i) => i % Math.max(1, Math.floor(z.pts.length / 60)) === 0);
  Z[yr] = zs;
}

if (has('--list-hash')) {
  for (const yr of YEARS) {
    const list = [...Z[yr].values()].filter(z => !z.manual).map(z => z.key);
    console.log(`${yr}: ${list.length} hash-coloured key(s)${list.length ? '\n  ' + list.join('\n  ') : ''}`);
  }
  process.exit(0);
}

// ---- keys -----------------------------------------------------------------
const free = new Set(splitList(opt('--keys')));
if (opt('--log') != null) {
  const want = opt('--map');
  let yr = null;
  for (const line of fs.readFileSync(opt('--log'), 'utf8').split('\n')) {
    const y = /^\s*(-?\d+)\s+\d+ shapes/.exec(line); if (y) yr = y[1];
    const m = /^\s*hash colour: "(.*)"\s*$/.exec(line);
    if (m && (want == null || yr === want)) free.add(m[1]);
  }
}
const fixed = new Map();
for (const s of splitList(opt('--fix'))) {
  const i = s.lastIndexOf('='); const k = s.slice(0, i).trim(), v = Number(s.slice(i + 1));
  if (i < 0 || !Number.isInteger(v) || v < 0 || v >= NP) { console.error(`bad --fix "${s}" (colour 0 … ${NP - 1})`); process.exit(1); }
  fixed.set(k, { c: v, why: 'fixed (--fix)' });
}
if (!free.size && !fixed.size) {
  console.error('nothing to do: give --keys, --log or --fix (see the head of tools/pick-colors.mjs)'); process.exit(1);
}
const onMaps = k => YEARS.filter(y => Z[y].has(k));
for (const k of [...free, ...fixed.keys()]) if (!onMaps(k).length) {
  console.warn(`! "${k}" is on no reviewed map (typo? colour key = GROUP, else NAME) — skipped`);
  free.delete(k); fixed.delete(k);
}

// ---- rule 6-1 through the registry ---------------------------------------
const readTSV = f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8').replace(/^﻿/, '').split('\n').slice(1).filter(Boolean).map(l => l.split('\t')) : [];
if (!has('--no-keep')) {
  const rules = new Map(JSON.parse(fs.readFileSync(rel('corrections/corrections.json'), 'utf8')).map(r => [r.id, r]));
  const breaks = new Set(readTSV(rel('corrections/colour-breaks.tsv')).map(r => r[0]));
  const entries = readTSV(rel('corrections/zone-maps.tsv'))
    .map(([key, y, id]) => { const p = rules.get(id)?.properties || {}; return { key, y, ck: p.GROUP || p.NAME }; })
    .filter(e => e.key && e.ck && YEARS.includes(e.y));
  for (const k of free) {
    if (fixed.has(k)) continue;
    const regKeys = new Set(entries.filter(e => e.ck === k).map(e => e.key));
    const cand = new Map();
    for (const e of entries) if (regKeys.has(e.key) && !breaks.has(e.key) && e.ck !== k && colors[e.ck] != null) cand.set(colors[e.ck], e);
    if (cand.size === 1) { const [[c, e]] = [...cand]; fixed.set(k, { c, why: `rule 6-1: as "${e.ck}" (${e.y}, registry key ${e.key})` }); }
    else if (cand.size > 1) console.warn(`! "${k}": registry gives several colours (${[...cand.keys()].join(', ')}) — not fixed, decide by the item`);
  }
}
for (const k of fixed.keys()) free.delete(k);

// ---- search ---------------------------------------------------------------
const col = new Map(); for (const yr of [...YEARS].reverse()) for (const z of Z[yr].values()) col.set(z.key, z.idx);
const orig = new Map(col);
const wasManual = k => YEARS.some(y => Z[y].get(k)?.manual);
for (const [k, { c }] of fixed) col.set(k, c);
const FREE = [...free];
const bb = z => z.bb || (z.bb = [Math.min(...z.pts.map(p => p[0])), Math.min(...z.pts.map(p => p[1])), Math.max(...z.pts.map(p => p[0])), Math.max(...z.pts.map(p => p[1]))]);
const near = {};
for (const k of FREE) { near[k] = [];
  for (const yr of YEARS) { const a = Z[yr].get(k); if (!a) continue; const A = bb(a);
    for (const b of Z[yr].values()) { if (b === a) continue; const B = bb(b);
      if (B[1] > A[3] + 25 || B[3] < A[1] - 25) continue;
      let d = Infinity; for (const p of a.pts) for (const q of b.pts) { const x = km(p, q); if (x < d) d = x; }
      if (d < 2100) near[k].push({ yr, o: b.key, d }); } } }
const pen = (c1, c2, d) => c1 === c2 ? (d < 2000 ? (2000 / Math.max(d, 20)) ** 2 + (d < 1000 ? 1000 : 0) : 0)
  : SIM[c1]?.[c2] ? (d < 1500 ? (1500 / Math.max(d, 20)) ** 2 + (d < 500 ? 300 : 0) : 0) : 0;
const kc = (k, c) => { let s = 0;
  for (const { yr, o, d } of near[k]) { const p = pen(c, col.get(o), d);
    s += CURRENT.includes(yr) ? p : p + CLOSED_WEIGHT * Math.max(0, p - pen(orig.get(k), orig.get(o), d)); }
  return s; };
const moveCost = (k, c) => (wasManual(k) && c !== orig.get(k) ? LAMBDA : 0);
const total = () => FREE.reduce((s, k) => s + kc(k, col.get(k)) + moveCost(k, col.get(k)), 0);
let seed = 17; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const before = total();
let best = new Map(FREE.map(k => [k, col.get(k)])), bestT = before;
for (let run = 0; run < 12 && FREE.length; run++) {
  FREE.forEach(k => col.set(k, orig.get(k)));
  const order = run === 0 ? [...FREE] : [...FREE].map(k => [rnd(), k]).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  let imp = true, pass = 0;
  while (imp && pass++ < 30) { imp = false;
    for (const k of order) { const cur = col.get(k); let bc = kc(k, cur) + moveCost(k, cur), bcol = cur;
      for (let c = 0; c < NP; c++) { if (c === cur) continue; const x = kc(k, c) + moveCost(k, c); if (x < bc - 1e-9) { bc = x; bcol = c; } }
      if (bcol !== cur) { col.set(k, bcol); imp = true; } } }
  const T = total(); if (T < bestT - 1e-9) { bestT = T; best = new Map(FREE.map(k => [k, col.get(k)])); }
}
best.forEach((v, k) => col.set(k, v));

// ---- check-colors before / after -------------------------------------------
const result = new Map([...[...fixed].map(([k, v]) => [k, v.c]), ...FREE.map(k => [k, col.get(k)])]);
const recolour = (topo, map) => { const t = structuredClone(topo);
  for (const g of t.objects.borders.geometries) { const p = g.properties || {}; const k = p.GROUP || p.NAME;
    if (p.NAME && !p.KIND && !p.SPECIES && map.has(k)) p.COLOR = map.get(k); }
  return t; };
const keyOf = line => [...line.matchAll(/"([^"]*)"/g)].map(m => m[1]);
const pkg = new Set(result.keys());
const lines = [];
const say = s => { lines.push(s); console.log(s); };
say(`pick-colors ${new Date().toISOString().slice(0, 16).replace('T', ' ')} — maps ${YEARS.join(' ')}; current (still being reviewed): ${CURRENT.join(' ') || '—'}`);
say(`penalty of the free keys: ${before.toFixed(0)} → ${bestT.toFixed(0)}`);
say('\nColours (key — maps — was → proposed — why):');
for (const [k, c] of result) {
  const was = orig.get(k); const why = fixed.get(k)?.why || 'picked';
  say(`  ${String(c).padStart(2)}  "${k}" [${onMaps(k).join(' ')}] — was ${was ?? '—'}${wasManual(k) ? '' : ' (hash)'} → ${c} — ${why}`);
}
say('\ncheck-colors warnings per map, before → after:');
let worse = false; const left = [];
for (const yr of YEARS) {
  const b = checkColors(TOPO[yr], AREA[yr]); const a = checkColors(recolour(TOPO[yr], result), AREA[yr]);
  const closed = !CURRENT.includes(yr);
  if (closed && a.length > b.length) worse = true;
  say(`  ${yr}${closed ? ' (closed)' : ''}: ${b.length} → ${a.length}${closed && a.length > b.length ? '   ← WORSE on a closed map: do not write, queue item for the owner' : ''}`);
  const had = new Set(b.map(l => l.replace(/, \d+ km$/, '')));
  for (const l of a) { const ks = keyOf(l); if (ks.some(k => pkg.has(k))) left.push({ yr, l, isNew: !had.has(l.replace(/, \d+ km$/, '')), bothFixed: ks.every(k => !free.has(k)) }); }
}
const fresh = left.filter(x => x.isNew), old = left.filter(x => !x.isNew);
say(`\nNew warnings (were not there before) that involve a key of the package (${fresh.length}):`);
for (const { yr, l, bothFixed } of fresh) say(`  ${yr}: ${l}${bothFixed ? '   — both sides fixed → queue item for the owner' : '   — the script found nothing better'}`);
if (!fresh.length) say('  none');
say(`\nWarnings that were there before and stay (${old.length}):`);
for (const { yr, l } of old) say(`  ${yr}: ${l}`);
if (!old.length) say('  none');

const out = opt('--out') || rel(`Claude outputs/pick-colors/pick-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')}.txt`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join('\n') + '\n');
console.log(`\nreport: ${path.relative(ROOT, out)}`);
if (has('--write')) {
  if (worse) { console.log('NOT written: a closed map got worse (see above).'); process.exit(1); }
  for (const [k, c] of result) colors[k] = c;
  colorsDoc.colors = colors;
  fs.writeFileSync(colorsFile, JSON.stringify(colorsDoc, null, 2) + '\n');
  console.log(`written to corrections/colors.json: ${result.size} key(s). Add a sentence to "_about" by hand (with the report path), then build again.`);
}
