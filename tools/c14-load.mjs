// =============================================================================
// c14-load.mjs — one source of radiocarbon dates for the project's scripts
// (items С-21, С-22, owner 08.12.2026). Used by tools/c14.mjs (and through it by
// check-anchors.mjs, zone-dates.mjs, "Claude outputs/c14-outside.mjs" etc.).
//
// Three sources, in this order (a later one never repeats an earlier one):
//   1. p3k14c 2025.07 (tools/c14-data/p3k14c.csv.gz) — as before;
//   2. NERD v6.0 (tools/c14-data/nerd.csv.gz; Palmisano et al. 2022, JOAD 10:2,
//      CC-BY 4.0) — Near East only; a NERD date is dropped when p3k14c has the
//      same lab number, or the same age ± error within ≈ 30 km;
//   3. the date inventory (corrections/source-dates.tsv) — dates read in our own
//      sources: rows with one measurement («A ± E») or a lab number AND a
//      calibrated range in «Калиброванная, до н. э.» (the range is taken as it is:
//      it was computed when the row was written; marine / OSL rows keep the
//      inventory's own range or are skipped when it has none). Dropped: «= база»,
//      rows whose lab number is in p3k14c / NERD with the same value, group rows
//      (several «±» or «…»), author's estimates without a measurement.
//      Place: «(lat / lon)» in «Район»; none — the place of the same lab number
//      in p3k14c / NERD («место — по базе»); none at all — no coordinates (the
//      date shows only in --site queries).
// Register of the base's errors (item С-14, column «В базе»): «ошибка базы» —
// the base date is kept for display but not counted (ignore = true), the
// inventory row is the date; «место неточно» with coordinates in the inventory —
// the base date is moved there.
// =============================================================================
import { readFileSync, writeFileSync, statSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const DIR = join(dirname(fileURLToPath(import.meta.url)), 'c14-data');
const INV = join(DIR, '..', '..', 'corrections', 'source-dates.tsv');
// NERD + inventory dates are cached (they take ≈ 1.5 s to merge); the cache is rebuilt when
// p3k14c, NERD, the inventory or this file change.
const CACHE = join(DIR, '..', '.cache', 'c14-extra.json');
const SELF = fileURLToPath(import.meta.url);

export function parseCSV(text) {
  const rows = []; let row = []; let f = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}

// old normalisation (kept for the errata register, as in c14.mjs before С-21)
export const normLab = s => String(s).toUpperCase().replace(/[^A-Z0-9]/g, '');
// for matching between sources: a number without digits ("AAR-", "RT-") is no number
const labKey = s => { const n = normLab(s || ''); return /\d/.test(n) ? n : ''; };
const toBP = y => (y < 0 ? 1950 - y - 1 : 1950 - y);           // year (BC negative) -> cal BP
const km = (a, b, c, d) => { const r = Math.PI / 180; const h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const COORD = /(−?-?\d{1,3}[.,]\d+)\s*\/\s*(−?-?\d{1,3}[.,]\d+)/;
const num = s => Number(s.replace('−', '-').replace(',', '.'));
export function coordsOf(text) {
  const m = COORD.exec(text || ''); if (!m) return null;
  const lat = num(m[1]), lon = num(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? [lat, lon] : null;
}
const ageErr = s => { const m = /(\d[\d\s  ]*)\s*±\s*(\d+)/.exec(s || ''); return m ? [Number(m[1].replace(/\D/g, '')), Number(m[2])] : null; };
const short = (r, n = 60) => (r.length > n ? r.slice(0, n - 2).trimEnd() + '…' : r);

/**
 * @param {{nerd?: boolean, opis?: boolean}} o  nerd/opis false = p3k14c only (old behaviour)
 * @returns {{ base: object[], col: object, extra: object[], ERRATA: Map, PLACE: Map, stats: object }}
 *   base  — p3k14c rows as arrays (unchanged), col — its column index;
 *   extra — NERD and inventory dates: { origin, lab, age, err, preset, lat, lon, name, country,
 *           mat, ref, note, key } (preset = { median, young, old } in cal BP for inventory dates);
 *   MOVE  — lab -> [lat, lon] (base date moved by «место неточно» with inventory coordinates).
 */
export function loadDates(o = {}) {
  const useNerd = o.nerd !== false, useOpis = o.opis !== false;
  const base = parseCSV(gunzipSync(readFileSync(join(DIR, 'p3k14c.csv.gz'))).toString('utf8'));
  const H = base.shift(); const col = Object.fromEntries(H.map((h, i) => [h, i]));

  // ---- the inventory: errata register (always) ----
  const inv = readFileSync(INV, 'utf8').replace(/^﻿/, '').split('\n').map(l => l.replace(/\r$/, '').split('\t'));
  const IH = inv.shift(); const I = Object.fromEntries(IH.map((h, i) => [h, i]));
  const ERRATA = new Map(), PLACE = new Map();
  for (const f of inv) {
    const lab = normLab(f[I['Лаб. номер']] || ''); if (!lab || !f[I['В базе']]) continue;
    for (const part of f[I['В базе']].split(' · ')) {
      if (part.startsWith('ошибка базы:') && !ERRATA.has(lab)) ERRATA.set(lab, part.slice(12).trim());
      if (part.startsWith('место неточно:') && !PLACE.has(lab)) PLACE.set(lab, part.slice(14).trim());
    }
  }
  const stats = { p3k14c: base.length, nerd: 0, nerdDup: 0, opis: 0, opisNoPlace: 0, opisDup: 0, moved: 0 };
  const extra = [], MOVE = new Map();
  if (!useNerd && !useOpis) return { base, col, extra, ERRATA, PLACE, MOVE, stats };
  const stamp = [join(DIR, 'p3k14c.csv.gz'), join(DIR, 'nerd.csv.gz'), INV, SELF].map(f => statSync(f).mtimeMs + ':' + statSync(f).size).join(';') + ';' + useNerd + useOpis;
  try {
    const c = JSON.parse(readFileSync(CACHE, 'utf8'));
    if (c.stamp === stamp) {
      for (const d of c.extra) { if (d.lat === null) d.lat = NaN; if (d.lon === null) d.lon = NaN; if (d.age === null) d.age = NaN; if (d.err === null) d.err = NaN; }
      return { base, col, extra: c.extra, ERRATA, PLACE, MOVE: new Map(c.move), stats: c.stats };
    }
  } catch { /* no cache yet */ }

  // index of what is already there: lab -> [{age, err, lat, lon, key}], value -> [lat, lon]
  const byLab = new Map(), byVal = new Map(), byCell = new Map();
  const add = (lab, age, err, lat, lon, key) => {
    const k = labKey(lab); if (k) { if (!byLab.has(k)) byLab.set(k, []); byLab.get(k).push({ age, err, lat, lon, key }); }
    const v = Math.round(age) + '|' + Math.round(err); if (!byVal.has(v)) byVal.set(v, []); byVal.get(v).push([lat, lon]);
  };
  const siteKey = (name, lat, lon) => (name || '?') + '|' + lat.toFixed(2) + '|' + lon.toFixed(2);
  for (const r of base) {
    if (r.length < H.length) continue;
    const lat = +r[col.Lat], lon = +r[col.Long], key = siteKey(r[col.SiteName], lat, lon);
    add(r[col.LabID], +r[col.Age], +r[col.Error], lat, lon, key);
    const cell = lat.toFixed(2) + '|' + lon.toFixed(2); if (!byCell.has(cell)) byCell.set(cell, key);
  }
  const sameValNear = (age, err, lat, lon) => (byVal.get(Math.round(age) + '|' + Math.round(err)) || []).some(([a, b]) => km(a, b, lat, lon) <= 30);

  // ---- NERD ----
  if (useNerd) {
    const N = parseCSV(gunzipSync(readFileSync(join(DIR, 'nerd.csv.gz'))).toString('utf8'));
    const NH = N.shift(); const nc = Object.fromEntries(NH.map((h, i) => [h, i]));
    for (const r of N) {
      if (r.length < NH.length) continue;
      const age = +r[nc.CRA], err = +r[nc.Error], lat = +r[nc.Latitude], lon = +r[nc.Longitude];
      if (!(age > 0 && err > 0) || !isFinite(lat) || !isFinite(lon)) continue;
      const k = labKey(r[nc.LabID]) || labKey(r[nc.OthLabID]);
      if ((k && byLab.has(k)) || sameValNear(age, err, lat, lon)) { stats.nerdDup++; continue; }
      const note = [];
      if (r[nc.Problems]) note.push('⚠ NERD: ' + r[nc.Problems] + (r[nc.Comments] ? ' (' + short(r[nc.Comments], 50) + ')' : ''));
      if (/[CDE]/.test(r[nc.LocQual])) note.push('место — приблизительно (NERD ' + r[nc.LocQual] + ')');
      if (r[nc.SiteContext]) note.push('контекст: ' + short(r[nc.SiteContext], 50));
      const key = byCell.get(lat.toFixed(2) + '|' + lon.toFixed(2)) || 'N:' + siteKey(r[nc.SiteName], lat, lon);
      const d = { origin: 'NERD', lab: r[nc.LabID] || '—', age, err, preset: null, lat, lon, name: r[nc.SiteName] || '?', country: r[nc.Country] + ', NERD',
        mat: [r[nc.Material], r[nc.Species]].filter(Boolean).join(', '), ref: r[nc.Source] || '', note, key };
      extra.push(d); stats.nerd++;
    }
    for (const d of extra) add(d.lab, d.age, d.err, d.lat, d.lon, d.key);   // the inventory is checked against both
  }

  // ---- the inventory ----
  if (useOpis) {
    const seen = new Set();
    for (const f of inv) {
      const g = h => (f[I[h]] || '').trim();
      const ds = g('Дата как в источнике'), vb = g('В базе'), labRaw = g('Лаб. номер');
      const cal = /(-?\d+)\s*…\s*(-?\d+)/.exec(g('Калиброванная, до н. э.'));
      const k = labKey(labRaw), ae = ageErr(ds), own = coordsOf(g('Район'));
      const hits = k ? byLab.get(k) || [] : [];
      // «место неточно» with our own coordinates: move the base date
      if (k && own && /место неточно/.test(vb) && hits.length && !MOVE.has(k)) { MOVE.set(k, own); stats.moved++; }
      if (vb.startsWith('= база')) continue;
      const nPm = (ds.match(/±/g) || []).length;
      if (!cal || nPm > 1 || /…/.test(ds) || (!nPm && !k)) continue;
      const errata = /ошибка базы/.test(vb);
      if (hits.length && !errata && (!ae || hits.some(h => Math.abs(h.age - ae[0]) <= 1 && Math.abs(h.err - ae[1]) <= 1))) { stats.opisDup++; continue; }
      const id = k || g('Стоянка, слой') + '|' + ds;
      if (seen.has(id)) { stats.opisDup++; continue; }
      seen.add(id);
      const name = (g('Стоянка, слой').split(',')[0] || '?').trim();
      let lat = NaN, lon = NaN, key; const note = [];
      if (own) { [lat, lon] = own; }
      else if (hits.length) { lat = hits[0].lat; lon = hits[0].lon; key = hits[0].key; note.push('место — по базе'); }
      if (own && !k && ae && sameValNear(ae[0], ae[1], lat, lon)) { stats.opisDup++; continue; }
      if (errata) note.push('ошибка базы — верная дата (опись)');
      else if (/расхождение с базой/.test(vb)) note.push('расхождение с базой');
      if (/место неточно/.test(vb) && !own) note.push('⚠ место неточно (опись)');
      if (/OSL|ОСЛ|\bTL\b/.test(ds)) note.push('OSL/TL');
      const a = Number(cal[1]), b = Number(cal[2]);
      const old = toBP(Math.min(a, b)), young = toBP(Math.max(a, b));
      const med = /^-?\d+$/.test(g('Медиана')) ? toBP(Number(g('Медиана'))) : Math.round((old + young) / 2);
      if (!isFinite(lat)) stats.opisNoPlace++;
      if (!key) key = isFinite(lat) ? (byCell.get(lat.toFixed(2) + '|' + lon.toFixed(2)) || 'O:' + siteKey(name, lat, lon)) : 'O:' + name + '|—';
      extra.push({ origin: 'опись', lab: labRaw || '—', age: ae ? ae[0] : NaN, err: ae ? ae[1] : NaN, dateText: ds,
        preset: { median: med, young, old, ranges: [[young, old]] }, lat, lon, name, country: 'опись',
        mat: g('Материал'), ref: g('Источник'), note, key });
      stats.opis++;
    }
  }
  try { mkdirSync(dirname(CACHE), { recursive: true }); writeFileSync(CACHE, JSON.stringify({ stamp, extra, move: [...MOVE], stats })); } catch { /* read-only: no cache */ }
  return { base, col, extra, ERRATA, PLACE, MOVE, stats };
}
