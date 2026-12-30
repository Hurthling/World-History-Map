// =============================================================================
// c14.mjs — radiocarbon dates near a map date, calibrated, with a verdict.
//
// Data (tools/c14-load.mjs, items С-21, С-22): p3k14c global radiocarbon database
// (Bird et al. 2022, Scientific Data; version 2025.07, data CC0, tools/c14-data/
// p3k14c.csv.gz) + NERD v6.0 (Near East; Palmisano et al. 2022, CC-BY 4.0,
// tools/c14-data/nerd.csv.gz) + the Chinese radiocarbon databank (Scientific Data
// 12:1665, 2025, CC BY 4.0, tools/c14-data/china.csv.gz; item С-24) + Arch14CZ (Czechia; Vondrovský et al.
// 2023, CC BY 4.0, tools/c14-data/arch14cz.csv.gz; item С-47) + the date
// inventory corrections/source-dates.tsv (dates read in our sources; its calibrated
// range is used as written) + the bases of the list tools/c14-data/local-bases.tsv: MedAfriCarbon
// (Mediterranean Africa; Lucarini et al. 2020, CC BY 4.0; item С-49) and local ones without an open
// licence, when their files are on this computer (14SEA, item С-45; aDRAC, item С-50). Dates are tagged
// [NERD] / [China] / [Arch14CZ] / [MedAfriCarbon] / [опись] / [14SEA]…; --no-local = without the local bases;
// --base-only = p3k14c alone, as before С-21.
// Calibration: IntCal20 (northern hemisphere) / SHCal20 (lat < 0), 95% HPD.
//
// Usage (examples):
//   node tools/c14.mjs --year -8000 --box -82,-20,-68,0        (lon W,S,E,N)
//   node tools/c14.mjs --year -8000 --near -17.0,-70.6 --km 80
//   node tools/c14.mjs --year -8000 --site "Asana" [--country Peru]
// Options:
//   --window N   show dates whose 95% range lies within N cal years of the
//                map date (default 2000); the verdict always uses ±1000/±250
//   --all        show every date of the selected sites
//   --brief      one line per site, no individual dates
//   --base-only  p3k14c only, errata only flagged (the behaviour before С-21)
//   --no-local   without the local bases (item С-45): what anyone gets from GitHub
// --site finds nothing: the name is there but without dates in the window (said so), or
// up to 5 similar names are shown (item С-28 п. 2(а)); the query is a piece of the name.
// --site shows ALL dates of the site, by any of the names its sources give it (item С-52): «Caninguiri»
// (aDRAC) also finds the inventory's «Канингири», and the inventory's rows of the same site without
// coordinates («без координат») are counted with the rest. Another name on the same point that is not
// known to be the same site is only mentioned («на той же точке»).
//
// Verdict per site (rules: docs/procedures/ref-items.md, ref-dates.md):
//   "on date"   — a 95% range covers the map date
//   "fork"      — dates both before and after, each within 1000 cal years
//                 (by the near edge of the range) — the ±1000 rule
//   "no"        — otherwise
//   "edge ±250" — the site's first or last date (median) lies within 250 cal
//                 years of the map date: the owner decides
// Gaps inside a site's sequence are NOT detected — read the dates.
// Known errors of the base and wrong base coordinates are read from the date
// inventory (corrections/source-dates.tsv, column «В базе», item С-14):
// «ошибка базы: …» is flagged "⚠ ошибка базы" at the date, counted at the site
// line and NOT counted in the verdict (the inventory's date is counted instead,
// item С-22); «место неточно: …» is shown at the site line (with the inventory's
// coordinates the date is moved there). Each date shows the
// reference the base gives for it («ссылка базы»).
// Sites with dates imported from CARD (Canada) are flagged "CARD: ..." — their
// coordinates are regional points without attribution (item С-12).
// =============================================================================

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DIR, loadDates, normLab, kin } from './c14-load.mjs';

// ---------- arguments ----------
const args = process.argv.slice(2);
const opt = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (!a.startsWith('--')) continue;
  const key = a.slice(2);
  const next = args[i + 1];
  if (next === undefined || next.startsWith('--') && !/^--?\d/.test(next)) opt[key] = true;
  else { opt[key] = next; i++; }
}
if (!opt.test && (!opt.year || !(opt.box || opt.near || opt.site))) {
  console.log('Usage: node tools/c14.mjs --year -8000 (--box W,S,E,N | --near LAT,LON --km 100 | --site NAME) [--country X] [--window 2000] [--all] [--brief] [--base-only] [--no-local]');
  process.exit(1);
}
const year = Number(opt.year);
const T = year < 0 ? 1950 - year - 1 : 1950 - year;   // map date in cal BP (no year 0)
const WINDOW = Number(opt.window ?? 2000);

// ---------- calibration curves (1-year grid) ----------
function loadCurve(name) {
  const pts = readFileSync(join(DIR, name), 'utf8').split('\n')
    .filter(l => /^\d/.test(l)).map(l => l.split(',').map(Number))
    .map(([cal, c14, sig]) => ({ cal, c14, sig })).sort((a, b) => a.cal - b.cal);
  const max = pts[pts.length - 1].cal;
  const mu = new Float64Array(max + 1), sg = new Float64Array(max + 1);
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k], b = pts[k + 1];
    for (let t = a.cal; t <= b.cal; t++) {
      const w = (t - a.cal) / (b.cal - a.cal || 1);
      mu[t] = a.c14 + w * (b.c14 - a.c14);
      sg[t] = a.sig + w * (b.sig - a.sig);
    }
  }
  return { pts, mu, sg, max };
}
const CURVES = { N: loadCurve('intcal20.14c'), S: loadCurve('shcal20.14c') };

// --test AGE,ERR[,S] — calibrate one date and exit (for checking against OxCal)
if (opt.test) {
  const [a, e, h] = String(opt.test).split(',');
  const c = calibrate(+a, +e, h === 'S' ? CURVES.S : CURVES.N);
  console.log(`${a} ± ${e} (${h === 'S' ? 'SHCal20' : 'IntCal20'}) → 95 %: ${c.ranges.slice().reverse().map(([y, o]) => o + '–' + y).join(', ')}; медиана ${c.median}`);
  process.exit(0);
}

function calibrate(age, err, curve) {
  const { pts, mu, sg, max } = curve;
  // coarse search for the relevant part of the curve
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) {
    if (Math.abs(p.c14 - age) <= 6 * Math.hypot(err, p.sig) + 300) { lo = Math.min(lo, p.cal); hi = Math.max(hi, p.cal); }
  }
  if (lo === Infinity) return null;
  lo = Math.max(0, lo - 100); hi = Math.min(max, hi + 100);
  const n = hi - lo + 1, pr = new Float64Array(n);
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const t = lo + i, s2 = err * err + sg[t] * sg[t], d = age - mu[t];
    pr[i] = Math.exp(-d * d / (2 * s2)) / Math.sqrt(s2); sum += pr[i];
  }
  if (!(sum > 0)) return null;
  // median
  let acc = 0, median = lo;
  for (let i = 0; i < n; i++) { acc += pr[i] / sum; if (acc >= 0.5) { median = lo + i; break; } }
  // 95.4% highest posterior density
  const idx = [...pr.keys()].sort((a, b) => pr[b] - pr[a]);
  const inc = new Uint8Array(n); acc = 0;
  for (const i of idx) { inc[i] = 1; acc += pr[i] / sum; if (acc >= 0.954) break; }
  const ranges = [];
  for (let i = 0; i < n; i++) {
    if (inc[i] && (i === 0 || !inc[i - 1])) ranges.push([lo + i, lo + i]);
    if (inc[i]) ranges[ranges.length - 1][1] = lo + i;
  }
  // merge ranges separated by < 20 years (cosmetic)
  const m = [];
  for (const r of ranges) { if (m.length && r[0] - m[m.length - 1][1] < 20) m[m.length - 1][1] = r[1]; else m.push(r); }
  const big = m.filter(([y, o]) => o - y >= 5);
  const out = big.length ? big : m;   // drop 1–4-year slivers
  return { median, ranges: out, young: out[0][0], old: out[out.length - 1][1] };
}

// ---------- data ----------
const BASE_ONLY = !!opt['base-only'];
const { base: rows, col, extra, ERRATA, PLACE, MOVE, CONFLICT, HINTS, locals } = loadDates(BASE_ONLY ? { nerd: false, opis: false, china: false, arch14cz: false, local: false } : { local: !opt['no-local'] });
const LOCAL = new Set(locals.map(b => b.label));   // bases of the list local-bases.tsv in use (items С-45, С-49, С-50)
const listed = open => locals.filter(b => b.open === open).map(b => `${b.label} (${b.cite})`).join(', ');
const shortRef = r => r.length > 70 ? r.slice(0, 68).trimEnd() + '…' : r;
const NCOL = Object.keys(col).length;
const toRad = d => d * Math.PI / 180;
function km(lat1, lon1, lat2, lon2) {
  const a = Math.sin(toRad(lat2 - lat1) / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(toRad(lon2 - lon1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}
let box, near, R;
if (opt.box) box = String(opt.box).split(',').map(Number);
if (opt.near) { near = String(opt.near).split(',').map(Number); R = Number(opt.km ?? 100); }
const siteQ = opt.site ? String(opt.site).toLowerCase() : null;
const countryQ = opt.country ? String(opt.country).toLowerCase() : null;

// Pre-filter by 14C age: dates far outside the window cannot change the verdict.
const MARGIN = WINDOW + 1500;
const ageLo = CURVES.N.mu[Math.max(0, T - MARGIN)] - 1000, ageHi = CURVES.N.mu[Math.min(CURVES.N.max, T + MARGIN)] + 1000;
const sites = new Map();
const inQ = (text, q) => String(text || '').toLowerCase().includes(q);
// ---------- --site: which dates make one site (item С-52) ----------
// A site of the loader (its key) may hold dates under several names. A name belongs to the site when a base
// of the list or Arch14CZ joined it by common dates, when the inventory's date took its place from the very
// same date of a listed base (С-51), or when the names are kin. Otherwise only the point is common (a chance
// lab number, a regional point): the name is a group of its own, «key§name».
const gidOf = new Map(), groups = new Map();   // extra date -> group; group -> { key, names, countries, n }
if (siteQ) {
  const pair = d => d.key + '§' + d.name, title = k => k.replace(/^[A-Z]:/, '').split('|')[0];
  const sure = d => !isFinite(d.lat) || d.origin === 'Arch14CZ' || LOCAL.has(d.origin) || d.note.some(n => /^место — по базе \S/.test(n)) || d.name === title(d.key) || kin(d.name, title(d.key));
  const own = new Set(extra.filter(sure).map(pair)), placed = new Map();
  for (const d of extra) {
    gidOf.set(d, own.has(pair(d)) ? d.key : pair(d));
    if (d.origin === 'опись' && isFinite(d.lat)) { if (!placed.has(d.name)) placed.set(d.name, []); placed.get(d.name).push(d); }
  }
  // an inventory row without coordinates joins the only site of its name — of the same source or area (namesakes!)
  for (const d of extra) if (d.origin === 'опись' && !isFinite(d.lat)) {
    const to = new Set((placed.get(d.name) || []).filter(p => p.ref === d.ref || kin(p.area, d.area)).map(p => gidOf.get(p)));
    if (to.size === 1) gidOf.set(d, [...to][0]);
  }
  const put = (gid, key, name, country) => {
    if (!groups.has(gid)) groups.set(gid, { key, names: new Set(), countries: new Set(), n: 0 });
    const g = groups.get(gid); g.names.add(name || '?'); g.countries.add(country); g.n++;
  };
  for (const r of rows) if (r.length >= NCOL) { const k = baseKey(r); put(k, k, r[col.SiteName], r[col.Country]); }
  for (const d of extra) { const g = gidOf.get(d); put(g, g.split('§')[0], d.name, d.country); }
}
function baseKey(r) { return (r[col.SiteName] || '?') + '|' + (+r[col.Lat]).toFixed(2) + '|' + (+r[col.Long]).toFixed(2); }
const picked = new Set([...groups].filter(([, g]) => [...g.names].some(n => inQ(n, siteQ)) && (!countryQ || [...g.countries].some(c => inQ(c, countryQ)))).map(([k]) => k));
const keep = (lat, lon, gid, country) =>
  !(box && !(lon >= box[0] && lon <= box[2] && lat >= box[1] && lat <= box[3])) &&
  !(near && !(km(lat, lon, near[0], near[1]) <= R)) &&
  (siteQ ? picked.has(gid) : !(countryQ && !country.toLowerCase().includes(countryQ)));
for (const r of rows) {
  if (r.length < NCOL) continue;
  let lat = +r[col.Lat], lon = +r[col.Long];
  const lab = normLab(r[col.LabID]);
  const moved = !BASE_ONLY && MOVE.get(lab);
  if (moved) [lat, lon] = moved;
  const key = baseKey(r);
  if (!keep(lat, lon, key, r[col.Country])) continue;
  const age = +r[col.Age], err = +r[col.Error];
  if (!(age > 0 && err > 0)) continue;
  if (!opt.all && (age + 4 * err < ageLo || age - 4 * err > ageHi)) continue;
  const c = calibrate(age, err, lat < 0 ? CURVES.S : CURVES.N);
  if (!c) continue;
  if (!sites.has(key)) sites.set(key, { name: r[col.SiteName] || '?', lat, lon, country: r[col.Country], dates: [], refs: new Set(), origins: new Set() });
  const s = sites.get(key);
  s.origins.add('p3k14c');
  if (r[col.Source] === 'CARD') s.card = true;   // item С-12: CARD points are regional
  const ref = r[col.Reference] && r[col.Reference] !== 'NA' ? r[col.Reference] : '';
  const note = [];
  if (moved) note.push('место — по описи');
  if (!BASE_ONLY && CONFLICT.has(lab)) note.push(CONFLICT.get(lab));   // item С-24
  if (HINTS.has(lab + '|' + Math.round(age))) note.push(HINTS.get(lab + '|' + Math.round(age)));   // items С-49, С-50
  s.dates.push({ lab: r[col.LabID], age, err, mat: r[col.Material] || r[col.Taxa] || '', period: r[col.Period], ref, src: r[col.Source], origin: 'p3k14c',
    ignore: !BASE_ONLY && ERRATA.has(lab), note, ...c });
  if (r[col.Reference] && r[col.Reference] !== 'NA') s.refs.add(r[col.Reference]);
  else if (r[col.Source]) s.refs.add('[' + r[col.Source] + ']');
}
// NERD, China, Arch14CZ and inventory dates (items С-21, С-22, С-24, С-47)
for (const d of extra) {
  const hasPlace = isFinite(d.lat) && isFinite(d.lon);
  if ((box || near) && !hasPlace) continue;
  const key = siteQ ? gidOf.get(d) : d.key;
  if (!sites.has(key) && !keep(hasPlace ? d.lat : 0, hasPlace ? d.lon : 0, key, d.country)) continue;   // joins a selected site
  let c;
  if (d.preset) {
    if (!opt.all && (d.preset.young > T + MARGIN || d.preset.old < T - MARGIN)) continue;
    c = d.preset;
  } else {
    if (!opt.all && (d.age + 4 * d.err < ageLo || d.age - 4 * d.err > ageHi)) continue;
    c = calibrate(d.age, d.err, d.lat < 0 ? CURVES.S : CURVES.N);
    if (!c) continue;
  }
  if (!sites.has(key)) sites.set(key, { name: d.name, lat: d.lat, lon: d.lon, country: d.country, dates: [], refs: new Set(), origins: new Set() });
  const s = sites.get(key);
  if (hasPlace && !isFinite(s.lat)) { s.lat = d.lat; s.lon = d.lon; }
  s.origins.add(d.origin);
  let note = d.origin === 'NERD' && CONFLICT.has(normLab(d.lab)) ? [...d.note, CONFLICT.get(normLab(d.lab))] : d.note;   // item С-24
  if (key !== d.key && !hasPlace) note = [...note, 'без координат: в проверках по карте не видна'];   // item С-52
  s.dates.push({ lab: d.lab, age: d.age, err: d.err, dateText: d.dateText, mat: d.mat, ref: d.ref, src: d.origin, origin: d.origin, note, ...c });
  if (d.ref) s.refs.add(`[${d.origin}] ${d.ref}`);
}

// ---------- verdict ----------
function verdict(s) {
  let on = false, before = Infinity, after = Infinity;   // before = older than T
  const ds = s.dates.filter(d => !d.ignore);              // «ошибка базы» is not counted (item С-22)
  for (const d of ds) {
    if (d.ranges.some(([y, o]) => y <= T && T <= o)) on = true;
    else if (d.young > T) before = Math.min(before, d.young - T);
    else if (d.old < T) after = Math.min(after, T - d.old);
  }
  const meds = ds.map(d => d.median);
  const first = Math.max(...meds), last = Math.min(...meds);
  const edges = [];
  if (first >= T - 250 && first <= T + 250) edges.push('начало');
  if (last >= T - 250 && last <= T + 250) edges.push('конец');
  let v;
  if (on) v = 'на дату';
  else if (before <= 1000 && after <= 1000) v = 'вилка ±1000';
  else v = 'нет';
  return { v, before, after, edges };
}

const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const rel = n => n === Infinity ? '—' : fmt(n);
// Hazelnut shell ('nutshell', 'hazelnut') is a terrestrial sample, not a marine one (item 3-110)
const marine = m => !/nut|hazel/i.test(m) && /shell|marine|mollus|coquill|concha/i.test(m);

// --site: the site's other names and the strangers on its point (item С-52)
const q1 = n => (inQ(n, siteQ) ? 0 : 1), few = (a, n) => a.slice(0, n).join(', ') + (a.length > n ? ' …' : '');
function namesOf(gid, title) {
  const g = groups.get(gid); if (!g) return '';
  const also = [...g.names].filter(n => n !== title).sort((a, b) => q1(a) - q1(b)).map(n => `«${n}»`);
  const near = [...groups].filter(([k, x]) => k !== gid && x.key === g.key && !picked.has(k)).map(([, x]) => `«${[...x.names][0]}» (дат ${x.n})`);
  const left = [...g.names].map(n => [n, 'O:' + n + '|—']).filter(([, k]) => k !== gid && groups.has(k) && !picked.has(k)).map(([n, k]) => `«${n}» (дат ${groups.get(k).n})`);
  return (also.length ? ' · другие имена: ' + few(also, 5) : '') + (near.length ? ' · на той же точке, не показано: ' + few(near, 3) : '')
    + (left.length ? ' · без координат, не объединено (тёзка?): ' + few(left, 3) : '');
}
const list = [...sites].map(([gid, s]) => ({ ...s, also: namesOf(gid, s.name), ...verdict(s) }))
  .filter(s => opt.all || s.dates.some(d => d.old >= T - WINDOW && d.young <= T + WINDOW))
  .sort((a, b) => ({ 'на дату': 0, 'вилка ±1000': 1, 'нет': 2 }[a.v] - { 'на дату': 0, 'вилка ±1000': 1, 'нет': 2 }[b.v]) || b.lat - a.lat);

console.log(`# Радиоуглерод: карта ${year < 0 ? -year + ' г. до н. э.' : year + ' г.'} = ${fmt(T)} кал. л. н.`);
console.log('Отбор: ' + [opt.box && 'прямоугольник ' + opt.box, opt.near && `в ${R} км от ${opt.near}`, siteQ && 'стоянка «' + opt.site + '»', countryQ && 'страна ' + opt.country].filter(Boolean).join(', ') + `; окно показа ±${WINDOW}.`);
console.log(BASE_ONLY ? `Источник: p3k14c 2025.07 (Bird et al. 2022, Scientific Data 9:27); калибровка IntCal20 / SHCal20 (южнее экватора), 95 %.`
  : `Источник: p3k14c 2025.07 (Bird et al. 2022, Scientific Data 9:27) + NERD v6.0 (Palmisano et al. 2022, JOAD 10:2) + китайская база (Scientific Data 12:1665, 2025) + Arch14CZ (Чехия; Vondrovský et al. 2023)${listed(true) ? ' + ' + listed(true) : ''} + опись дат${listed(false) ? ' + местные базы: ' + listed(false) : ''}; калибровка IntCal20 / SHCal20 (южнее экватора), 95 % (у дат описи — интервал из описи).`);
console.log(`Стоянок: ${list.length} (на дату: ${list.filter(s => s.v === 'на дату').length}, по вилке: ${list.filter(s => s.v === 'вилка ±1000').length}, нет: ${list.filter(s => s.v === 'нет').length}).\n`);

// --site found nothing (item С-28 п. 2(а)): say why — the name is there but has no dates in the
// window, or no such name at all: then up to 5 similar names (spelling variants of transcription)
if (siteQ && !list.length) {
  const names = new Map();   // lower-case name -> { name, country, n }
  const put = (name, country) => {
    if (!name || (countryQ && !String(country).toLowerCase().includes(countryQ))) return;
    const k = name.toLowerCase(); if (!names.has(k)) names.set(k, { name, country, n: 0 }); names.get(k).n++;
  };
  for (const r of rows) if (r.length >= NCOL) put(r[col.SiteName], r[col.Country]);
  for (const d of extra) put(d.name, d.country);
  const hit = [...names.values()].filter(x => x.name.toLowerCase().includes(siteQ));
  if (hit.length) {
    console.log(`Название «${opt.site}» есть (стоянок: ${hit.length}${hit.length <= 5 ? ' — ' + hit.map(x => `${x.name} (${x.country})`).join('; ') : ''}), но дат в окне ±${WINDOW} нет: --all — все даты, --window N — шире окно.`);
  } else {
    const flat = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-zа-яё0-9]+/g, '');
    const grams = s => { const g = new Map(); for (let i = 0; i < s.length - 1; i++) { const k = s.slice(i, i + 2); g.set(k, (g.get(k) || 0) + 1); } return g; };
    const dice = (a, b) => { if (a.length < 2 || b.length < 2) return a === b ? 1 : 0; const A = grams(a), B = grams(b); let n = 0;
      for (const [k, v] of A) n += Math.min(v, B.get(k) || 0); return 2 * n / (a.length + b.length - 2); };
    const q = flat(siteQ), words = siteQ.toLowerCase().split(/[^a-zа-яё0-9À-ɏ]+/i).map(flat).filter(w => w.length >= 4);
    const score = x => { const f = flat(x.name); let s = dice(q, f);
      for (const w of words) { if (f.includes(w)) s = Math.max(s, 0.8 + 0.2 * w.length / Math.max(f.length, 1)); else s = Math.max(s, 0.9 * dice(w, f)); }
      return s; };
    const best = [...names.values()].map(x => ({ ...x, s: score(x) })).filter(x => x.s >= 0.45).sort((a, b) => b.s - a.s || b.n - a.n).slice(0, 5);
    console.log(best.length ? `Стоянки «${opt.site}» нет. Похожие названия: ${best.map(x => `«${x.name}» (${x.country}; дат ${x.n})`).join('; ')} — проверить разночтения и запросить снова.`
      : `Стоянки «${opt.site}» нет, похожих названий тоже (запрос — кусок названия, без лишних слов: «Xinglong», не «Xinglong (Hebei»).`);
  }
  console.log('');
}

for (const s of list) {
  const edge = s.edges.length ? ` · **окно ±250: ${s.edges.join(', ')}**` : '';
  const nErr = s.dates.filter(d => d.origin === 'p3k14c' && ERRATA.has(normLab(d.lab))).length;
  const errMark = nErr ? ` · ⚠ ошибки базы — дат: ${nErr} (опись)` : '';
  const pl = s.dates.filter(d => d.origin === 'p3k14c').map(d => PLACE.get(normLab(d.lab))).find(Boolean);
  const placeMark = pl ? ` · место неточно: ${pl}` : '';
  const where = isFinite(s.lat) ? `${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}` : 'координат нет';
  const orig = BASE_ONLY || (s.origins.size === 1 && s.origins.has('p3k14c')) ? '' : ' · даты: ' + ['p3k14c', 'NERD', 'China', 'Arch14CZ', 'опись', ...LOCAL].filter(o => s.origins.has(o)).map(o => `${o} ${s.dates.filter(d => d.origin === o).length}`).join(', ');
  console.log(`## ${s.name} (${s.country}) — ${where} — **${s.v}**${edge} · ближайшая до: ${rel(s.before)} л., после: ${rel(s.after)} л.${errMark}${placeMark}${s.card ? ' · CARD: координаты — общая точка района, атрибуция — сверить по CARD' : ''}${orig}${s.also}`);
  if (opt.brief) continue;
  const ds = s.dates.filter(d => opt.all || (d.old >= T - WINDOW && d.young <= T + WINDOW)).sort((a, b) => b.median - a.median);
  for (const d of ds) {
    const r = d.ranges.slice().reverse().map(([y, o]) => `${fmt(o)}–${fmt(y)}`).join(', ');
    const tail = (d.note && d.note.length ? ' · ' + d.note.join(' · ') : '') + (d.ignore ? ' · НЕ УЧИТЫВАЕТСЯ (ошибка базы; верная дата — в описи)' : '');
    if (d.origin === 'опись') console.log(`- ${d.lab}: ${d.dateText} → ${r} кал. л. н. (медиана ${fmt(d.median)})${d.mat ? ' · ' + d.mat : ''}${tail} · [опись] ${shortRef(d.ref)}`);
    else if (d.origin === 'NERD' || d.origin === 'China' || d.origin === 'Arch14CZ' || LOCAL.has(d.origin)) console.log(`- ${d.lab}: ${fmt(d.age)} ± ${d.err} ¹⁴C → ${r} кал. л. н. (медиана ${fmt(d.median)})${d.mat ? ' · ' + d.mat : ''}${marine(d.mat) ? ' · ⚠ морской/раковина — резервуарный эффект не учтён' : ''}${tail} · [${d.origin}] ${d.ref ? shortRef(d.ref) : 'ссылки нет'}`);
    else console.log(`- ${d.lab}: ${fmt(d.age)} ± ${d.err} ¹⁴C → ${r} кал. л. н. (медиана ${fmt(d.median)})${d.mat ? ' · ' + d.mat : ''}${marine(d.mat) ? ' · ⚠ морской/раковина — резервуарный эффект не учтён' : ''}${ERRATA.has(normLab(d.lab)) ? ' · ⚠ ошибка базы: ' + ERRATA.get(normLab(d.lab)) : ''}${tail} · ссылка базы: ${d.ref ? shortRef(d.ref) : 'нет [' + d.src + ']'}`);
  }
  const hidden = s.dates.length - ds.length;
  if (hidden > 0) console.log(`- (ещё ${hidden} дат вне окна; --all — показать)`);
  if (s.refs.size) console.log(`- Источники: ${[...s.refs].slice(0, 4).join('; ')}${s.refs.size > 4 ? ' …' : ''}`);
  console.log('');
}
