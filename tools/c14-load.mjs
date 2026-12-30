// =============================================================================
// c14-load.mjs — one source of radiocarbon dates for the project's scripts
// (items С-21, С-22, owner 08.12.2026; С-24, 09.12.2026; С-46, С-47, 28.12.2026). Used by tools/c14.mjs (and
// through it by check-anchors.mjs, zone-dates.mjs, tools/c14-outside.mjs etc.).
//
// Five open sources, in this order (a later one never repeats an earlier one):
//   1. p3k14c 2025.07 (tools/c14-data/p3k14c.csv.gz) — as before;
//   2. NERD v6.0 (tools/c14-data/nerd.csv.gz; Palmisano et al. 2022, JOAD 10:2,
//      CC-BY 4.0) — Near East only; a NERD date is dropped when p3k14c has the
//      same lab number, or the same age ± error within ≈ 30 km;
//   3. the Chinese radiocarbon databank (tools/c14-data/china.csv.gz; Scientific Data
//      12:1665, 2025, Zenodo 10.5281/zenodo.17107786 v4, CC BY 4.0) — item С-24. A date
//      is dropped when p3k14c or NERD has the same lab number (letter / digit groups,
//      leading zeros ignored) with the same age ± 1, or — with no such lab number — when
//      exactly one p3k14c / NERD date of the same age ± 1 lies within ≈ 30 km. Several
//      such dates ("ambiguous") — not merged: both shown. Same lab number with another
//      age — both shown with ⚠ (CONFLICT; to be sorted out by the first publication).
//      The databank's own calibrated ranges are not used: the 14C age is calibrated here;
//   4. Arch14CZ (tools/c14-data/arch14cz.csv.gz; Vondrovský, Demján, Dreslerová 2023,
//      https://arch14.aiscr.cz, CC BY 4.0) — Czechia, item С-47 (in place of LASOLES, С-46, which is
//      one of its sources). Repeats are looked for as strictly as in the local bases (6.): the same lab
//      number (labKeys) with the same age ± 1; no common number — ONE earlier date with the same age ± 1
//      and error ± 1 within 30 km whose own number Arch14CZ does not have, and: the Arch14CZ date has no
//      number and lies within 3 km, or the numbers are alike (one digit, two swapped), or the values are
//      not round (6963 ± 43); otherwise «возможно, та же дата … не слито». Same number, another age —
//      both shown with ⚠. The authors' own remark on a doubtful date — ⚠ too; such dates are counted in
//      the verdict (as in NERD).
//      An Arch14CZ site joins the p3k14c site it shares dates with, else one with
//      the same name (all the words) within 5 km, else it stands by itself: neighbours are not mixed;
//   5. the date inventory (corrections/source-dates.tsv) — dates read in our own
//      sources: EVERY row with «Калиброванная, до н. э.» filled (item С-29, owner
//      16.12.2026: the default is «take») — with or without «A ± E» and a lab number,
//      the author's estimates and group rows too (the range is taken as it is: it was
//      computed when the row was written; a single year — a point). Dropped only:
//      «= база»; rows whose lab number(s) are in p3k14c / NERD / China / Arch14CZ with the same
//      value; rows marked «не в проверки: <reason>, <item>» in «Оценка». Such a date
//      without a measurement carries the note «по автору», a group row — «сводная
//      строка»: a group row that decides something goes to the owner (mark it or split it).
//      Site name: «Стоянка, слой» up to the first comma outside brackets (item С-28 п. 2(б)).
//      Place: «(lat / lon)» in «Район»; none — the place of the same lab number
//      in p3k14c / NERD / China / Arch14CZ («место — по базе») — only if the age is the same (± 1) or the site
//      names are kin: a lab number alone may be a chance or a misprint (item С-53; the refused one is named
//      in the note «место базы не взято»); else of the same date in a base of the list (6., item С-51:
//      «место — по базе <label>»; not when «В базе» says «место неточно»); none at all — no coordinates (the date shows only in --site queries).
//      «⚠ LASOLES: <doubt>» in «Оценка» (item С-47): the doubt of an earlier Czech base about a date
//      the bases above have — shown at that date (the same lab number, age ± 1), whatever the row's
//      own fate; a hint, not «ошибка базы»: the date is counted.
//   6. the bases of the list tools/c14-data/local-bases.tsv: A NEW BASE = its own import script and
//      a line there, this file does not change. Local ones (item С-45, owner 26.12.2026) — without an
//      open licence (14SEA; aDRAC, Central Africa, item С-50): their files are only on the owner's
//      computer (Sources/Databases/local/, not in git). Open ones, «Открытая» = да (MedAfriCarbon,
//      Mediterranean Africa, item С-49): the file is in tools/c14-data/. A date is dropped when an open base or
//      the inventory has the same lab number (labKeys) with the same age ± 1; when the
//      inventory has rejected it («не в проверки»); when the inventory has the same age ± error
//      at the same place or site name and one of the two has no lab number; a combined date
//      («A + B») — when any of its parts is known. Same number, another age — both shown
//      with ⚠. (Twins without a common number in the OPEN bases are sorted out by the import
//      script: local_common.py.) Place: site-coords.tsv; none — the date shows only in --site.
//      MedAfriCarbon and aDRAC also have rows «= база: <base> <lab number>»: the date is in an open base,
//      the row adds its culture and remarks to it — HINTS «lab|age» for p3k14c, note for the others.
//      The file is absent — one line of warning, everything else works as before.
//      loadDates({ local: false }) = without the local bases: what anyone gets from GitHub.
// Register of the base's errors (item С-14, column «В базе»): «ошибка базы» —
// the base date is kept for display but not counted (ignore = true), the
// inventory row is the date; «место неточно» with coordinates in the inventory —
// the base date is moved there.
// =============================================================================
import { readFileSync, writeFileSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const DIR = join(dirname(fileURLToPath(import.meta.url)), 'c14-data');
const INV = join(DIR, '..', '..', 'corrections', 'source-dates.tsv');
// NERD + inventory dates are cached (they take ≈ 1.5 s to merge); the cache is rebuilt when
// p3k14c, NERD, the Chinese databank, Arch14CZ, the inventory or this file change.
const CACHE = join(DIR, '..', '.cache', 'c14-extra.json');
const SELF = fileURLToPath(import.meta.url);
// local bases (item С-45): their merged dates have a cache of their own (also outside git)
const LOCAL_LIST = join(DIR, 'local-bases.tsv'), SITE_COORDS = join(DIR, 'site-coords.tsv');
const LOCAL_CACHE = join(DIR, '..', '.cache', 'c14-local.json');
const LISTED_OPEN_CACHE = join(DIR, '..', '.cache', 'c14-listed-open.json');   // local: false — only the open bases of the list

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
// a Russian lab code is read as Latin, «Ле-5387» = «Le-5387» (item С-32) — the same as lab_norm() in tools/opis_common.py
const CYR = Object.fromEntries([...'АБВГДЕЁЖЗИІЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ'].map((c, i) => [c, 'A B V G D E E ZH Z I I I K L M N O P R S T U F KH TS CH SH SH  Y  E IU IA'.split(' ')[i]]));
const LOOK = Object.fromEntries([...'АВЕКМНОРСТУХІ'].map((c, i) => [c, 'ABEKMHOPCTYXI'[i]]));
const ONE_LAB = /^\s*[A-ZА-ЯЁІ][A-ZА-ЯЁІ.\s/–—-]{0,14}\d+[\s–—-]*[A-ZА-ЯЁІ]?\s*$/;
export const normLab = v => {
  let s = String(v).toUpperCase();
  if (/[А-ЯЁІ]/.test(s) && ONE_LAB.test(s)) {
    const t = /[A-Z]/.test(s.match(/^\D*/)[0]) ? LOOK : CYR;
    s = [...s].map(c => t[c] ?? CYR[c] ?? c).join('');
  }
  return s.replace(/[^A-Z0-9]/g, '');
};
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
// every «A ± E» of a cell (a group row has several)
const agesErr = s => [...String(s || '').matchAll(/(\d[\d\s  ]*)\s*±\s*(\d+)/g)].map(m => [Number(m[1].replace(/\D/g, '')), Number(m[2])]);
// «Калиброванная, до н. э.»: «-A … -B» (a note after it is allowed) or a single year «≈ -5300» -> [old, young]
const calOf = s => {
  const t = String(s || '').replace(/−/g, '-');
  const m = /(-?\d+)\s*…\s*(-?\d+)/.exec(t); if (m) return [Number(m[1]), Number(m[2])];
  const p = /^\s*[≈~]?\s*(-?\d{1,6})\s*$/.exec(t); return p ? [Number(p[1]), Number(p[1])] : null;
};
const SKIP = /не в проверки/i;   // the mark in «Оценка» (item С-29)
const ageErr = s => { const m = /(\d[\d\s  ]*)\s*±\s*(\d+)/.exec(s || ''); return m ? [Number(m[1].replace(/\D/g, '')), Number(m[2])] : null; };
// The site's name in the inventory: up to the first comma OUTSIDE brackets (item С-28 п. 2(б)):
// «Xinglong (Hebei, Kangbao), layer 2» -> «Xinglong (Hebei, Kangbao)», not «Xinglong (Hebei».
export function firstPart(s) {
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(' || c === '[') depth++;
    else if ((c === ')' || c === ']') && depth > 0) depth--;
    else if (c === ',' && depth === 0) return s.slice(0, i);
  }
  return depth > 0 ? s.split(',')[0] : s;   // a bracket never closed (OCR rows): the old way
}
const short = (r, n = 60) => (r.length > n ? r.slice(0, n - 2).trimEnd() + '…' : r);

/**
 * @param {{nerd?: boolean, opis?: boolean}} o  nerd/opis false = p3k14c only (old behaviour)
 * @returns {{ base: object[], col: object, extra: object[], ERRATA: Map, PLACE: Map, stats: object }}
 *   base  — p3k14c rows as arrays (unchanged), col — its column index;
 *   extra — NERD, China, Arch14CZ and inventory dates: { origin, lab, age, err, preset, lat, lon, name, country,
 *           mat, ref, note, key } (preset = { median, young, old } in cal BP for inventory dates);
 *   MOVE  — lab -> [lat, lon] (base date moved by «место неточно» with inventory coordinates);
 *   CONFLICT — lab -> ⚠ text: a p3k14c / NERD date whose lab number the Chinese databank or Arch14CZ has
 *           with another age (items С-24, С-47; both dates are shown until sorted out); also the
 *           «⚠ LASOLES: …» hints of the inventory for p3k14c dates (item С-47).
 *   HINTS — lab|age -> text: what the listed bases tell about a p3k14c date (items С-49, С-50);
 *   locals — [{ label, cite, open, dates }]: the bases of the list in use (items С-45, С-49, С-50); their dates
 *           are in extra with { origin: label, local: true (open ones — false), calib: { median, young, old } }.
 */
export function loadDates(o = {}) {
  const r = loadOpen(o); r.locals = []; r.HINTS = new Map();
  const baseOnly = o.nerd === false && o.opis === false && o.china === false && o.arch14cz === false;
  return baseOnly ? r : addListed(r, o.local === false);
}

function loadOpen(o) {
  const useNerd = o.nerd !== false, useOpis = o.opis !== false, useChina = o.china !== false, useCz = o.arch14cz !== false;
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
  const stats = { p3k14c: base.length, nerd: 0, nerdDup: 0, china: 0, chinaDup: 0, chinaDupNear: 0, chinaAmbig: 0, chinaConflict: 0,
    arch14cz: 0, arch14czDup: 0, arch14czDupNear: 0, arch14czAmbig: 0, arch14czConflict: 0, arch14czDoubts: 0,
    opis: 0, opisNoPlace: 0, opisAlien: 0, opisDup: 0, opisAuthor: 0, opisGroup: 0, opisSkip: 0, moved: 0, doubts: 0, doubtsLost: [] };
  const extra = [], MOVE = new Map(), CONFLICT = new Map();
  if (!useNerd && !useOpis && !useChina && !useCz) return { base, col, extra, ERRATA, PLACE, MOVE, CONFLICT, stats };
  const stamp = [join(DIR, 'p3k14c.csv.gz'), join(DIR, 'nerd.csv.gz'), join(DIR, 'china.csv.gz'), join(DIR, 'arch14cz.csv.gz'), INV, SELF].map(f => statSync(f).mtimeMs + ':' + statSync(f).size).join(';') + ';' + useNerd + useOpis + useChina + useCz;
  try {
    const c = JSON.parse(readFileSync(CACHE, 'utf8'));
    if (c.stamp === stamp) {
      for (const d of c.extra) { if (d.lat === null) d.lat = NaN; if (d.lon === null) d.lon = NaN; if (d.age === null) d.age = NaN; if (d.err === null) d.err = NaN; }
      return { base, col, extra: c.extra, ERRATA, PLACE, MOVE: new Map(c.move), CONFLICT: new Map(c.conflict || []), stats: c.stats };
    }
  } catch { /* no cache yet */ }

  // index of what is already there: lab -> [{age, err, lat, lon, key, name}], value -> [lat, lon]
  const byLab = new Map(), byVal = new Map(), byCell = new Map();
  const add = (lab, age, err, lat, lon, key, name) => {
    const k = labKey(lab); if (k) { if (!byLab.has(k)) byLab.set(k, []); byLab.get(k).push({ age, err, lat, lon, key, name }); }
    const v = Math.round(age) + '|' + Math.round(err); if (!byVal.has(v)) byVal.set(v, []); byVal.get(v).push([lat, lon]);
  };
  const siteKey = (name, lat, lon) => (name || '?') + '|' + lat.toFixed(2) + '|' + lon.toFixed(2);
  for (const r of base) {
    if (r.length < H.length) continue;
    const lat = +r[col.Lat], lon = +r[col.Long], key = siteKey(r[col.SiteName], lat, lon);
    add(r[col.LabID], +r[col.Age], +r[col.Error], lat, lon, key, r[col.SiteName]);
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
    for (const d of extra) add(d.lab, d.age, d.err, d.lat, d.lon, d.key, d.name);   // the inventory is checked against both
  }

  // ---- the Chinese radiocarbon databank (item С-24) ----
  if (useChina) {
    // lab numbers compared by letter / digit groups without leading zeros: "ZK-0952" = "ZK 952"
    const labKey2 = s => { const t = String(s || '').toUpperCase().match(/[A-Z]+|\d+/g) || [];
      return t.some(x => /\d/.test(x)) ? t.map(x => (/\d/.test(x) ? String(Number(x)) : x)).join('-') : ''; };
    const nmz = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const L2 = new Map(), AGE = new Map(), NAMES = new Map();
    const put = (lab, age, err, lat, lon, origin) => {
      const d = { lab, age, err, lat, lon, origin, used: false };
      const k = labKey2(lab); if (k) { if (!L2.has(k)) L2.set(k, []); L2.get(k).push(d); }
      const a = Math.round(age); if (!AGE.has(a)) AGE.set(a, []); AGE.get(a).push(d);
    };
    for (const r of base) {
      if (r.length < H.length) continue;
      const lat = +r[col.Lat], lon = +r[col.Long];
      put(r[col.LabID], +r[col.Age], +r[col.Error], lat, lon, 'p3k14c');
      const n = nmz(r[col.SiteName]); if (n.length >= 3) { if (!NAMES.has(n)) NAMES.set(n, []); NAMES.get(n).push([lat, lon, siteKey(r[col.SiteName], lat, lon)]); }
    }
    for (const d of extra) put(d.lab, d.age, d.err, d.lat, d.lon, d.origin);   // NERD
    const C = parseCSV(gunzipSync(readFileSync(join(DIR, 'china.csv.gz'))).toString('utf8'));
    const CH = C.shift(); const cc = Object.fromEntries(CH.map((h, i) => [h, i]));
    const own = new Map();   // the databank's own repeats: lab key -> ages taken
    const added = [];
    for (const r of C) {
      if (r.length < CH.length) continue;
      const age = +r[cc.Age], err = +r[cc.Error], lat = +r[cc.Lat], lon = +r[cc.Long];
      if (!(age > 0 && err > 0) || !isFinite(lat) || !isFinite(lon)) continue;
      const k = labKey2(r[cc.LabID]);
      if (k && (own.get(k) || []).some(a => Math.abs(a - age) <= 1)) { stats.chinaDup++; continue; }
      const note = [];
      const hits = k ? L2.get(k) || [] : [];
      if (hits.length) {
        if (hits.some(h => Math.abs(h.age - age) <= 1)) { stats.chinaDup++; continue; }
        note.push('⚠ тот же лаб. номер, другой возраст: ' + hits.map(h => `${h.origin} ${Math.round(h.age)} ± ${Math.round(h.err)}`).join('; ') + ' — разобрать по первой публикации (С-24)');
        for (const h of hits) CONFLICT.set(normLab(h.lab), `⚠ в китайской базе тот же номер, другой возраст: ${age} ± ${err} — разобрать по первой публикации (С-24)`);
        stats.chinaConflict++;
      } else {
        const a = Math.round(age);
        const cand = [a - 1, a, a + 1].flatMap(x => AGE.get(x) || [])
          .filter(h => Math.abs(h.age - age) <= 1 && Math.abs(h.lat - lat) < 0.5 && km(h.lat, h.lon, lat, lon) <= 30);
        if (cand.length === 1 && !cand[0].used) { cand[0].used = true; stats.chinaDupNear++; continue; }
        if (cand.length) {
          note.push('возможно, та же дата: ' + cand.slice(0, 3).map(h => `${h.origin} ${h.lab || '—'}`).join(', ') + (cand.length > 3 ? ' …' : '') + ' (тот же возраст в ≤ 30 км) — не слито');
          stats.chinaAmbig++;
        }
      }
      if (k) { if (!own.has(k)) own.set(k, []); own.get(k).push(age); }
      if (r[cc.Culture]) note.push('культура: ' + short(r[cc.Culture], 40) + (r[cc.Era] ? ' (' + r[cc.Era] + ')' : ''));
      if (r[cc.Context]) note.push('контекст: ' + short(r[cc.Context], 40));
      let key = byCell.get(lat.toFixed(2) + '|' + lon.toFixed(2));
      if (!key) { const s = (NAMES.get(nmz(r[cc.SiteName])) || []).find(([p, q]) => km(p, q, lat, lon) <= 30); key = s ? s[2] : 'C:' + siteKey(r[cc.SiteName], lat, lon); }
      const d = { origin: 'China', lab: r[cc.LabID] || '—', age, err, preset: null, lat, lon,
        name: (r[cc.SiteName] || '?') + (r[cc.Byname] && nmz(r[cc.Byname]) !== nmz(r[cc.SiteName]) ? ' / ' + r[cc.Byname] : ''),   // --site finds either
        country: (r[cc.Province] || '?') + ', China', mat: [r[cc.Material], r[cc.Species]].filter(Boolean).join(', '),
        ref: (r[cc.OrigPub] || '') + (r[cc.OrigDOI] ? ', doi:' + r[cc.OrigDOI] : ''), note, key };
      added.push(d); stats.china++;
    }
    for (const d of added) { extra.push(d); add(d.lab, d.age, d.err, d.lat, d.lon, d.key, d.name); }   // the inventory is checked against them too
  }

  // ---- Arch14CZ, Czechia (item С-47) ----
  if (useCz) {
    const Z = parseCSV(gunzipSync(readFileSync(join(DIR, 'arch14cz.csv.gz'))).toString('utf8'));
    const ZH = Z.shift(), zc = Object.fromEntries(ZH.map((h, i) => [h, i]));
    const rows = Z.filter(r => r.length >= ZH.length && +r[zc.Age] > 0 && +r[zc.Error] > 0 && isFinite(+r[zc.Lat]) && isFinite(+r[zc.Long]));
    const L = new Map(), A = new Map();   // the earlier bases: lab key -> dates, age -> dates
    const put = d => {
      for (const k of labKeys(d.lab)) { if (!L.has(k)) L.set(k, []); L.get(k).push(d); }
      const a = Math.round(d.age); if (!A.has(a)) A.set(a, []); A.get(a).push(d);
    };
    for (const r of base) {
      if (r.length < H.length) continue;
      const lat = +r[col.Lat], lon = +r[col.Long];
      put({ lab: r[col.LabID], age: +r[col.Age], err: +r[col.Error], lat, lon, name: r[col.SiteName] || '?', key: siteKey(r[col.SiteName], lat, lon), origin: 'p3k14c' });
    }
    for (const d of extra) put(d);   // NERD, China
    const own = new Set(rows.flatMap(r => labKeys(r[zc.LabID]))), seen = new Set(), joins = new Map(), added = [];
    const sid = r => r[zc.SiteName];
    const join1 = (r, h) => { const s = sid(r); if (!joins.has(s)) joins.set(s, new Map()); const m = joins.get(s); m.set(h.key, (m.get(h.key) || 0) + 1); };
    // the authors' doubt about a date an earlier base has: shown at that date (item С-48)
    const doubtAt = (r, hs) => {
      if (!r[zc.Problem]) return;
      const t = '⚠ Arch14CZ: ' + short(r[zc.Problem], 90);
      for (const h of hs) {
        if (h.note) { h.note.push(t); continue; }   // NERD, China
        const n = normLab(h.lab), was = CONFLICT.get(n);
        CONFLICT.set(n, was && !was.includes(t) ? was + ' · ' + t : t);
      }
      stats.arch14czDoubts++;
    };
    for (const r of rows) {
      const age = +r[zc.Age], err = +r[zc.Error], lat = +r[zc.Lat], lon = +r[zc.Long], lab = r[zc.LabID], keys = labKeys(lab), note = [];
      const at = h => km(h.lat, h.lon, lat, lon), text = h => `${h.origin} ${Math.round(h.age)} ± ${Math.round(h.err)}`;
      if (keys.length && seen.has(keys[0] + '|' + age)) { stats.arch14czDup++; continue; }
      if (keys.length) seen.add(keys[0] + '|' + age);
      const hits = [...new Set(keys.flatMap(k => L.get(k) || []))];
      const same = hits.filter(h => Math.abs(h.age - age) <= 1);
      if (same.length) { for (const h of same) if (at(h) <= 30) join1(r, h); doubtAt(r, same); stats.arch14czDup++; continue; }
      if (hits.length) {
        const here = hits.filter(h => at(h) <= 30);
        note.push(here.length ? '⚠ тот же лаб. номер, другой возраст: ' + [...new Set(here.map(text))].join('; ') + ' — разобрать по первой публикации (С-47)'
          : '⚠ тот же лаб. номер у другой стоянки: ' + [...new Set(hits.map(h => `${h.name} (${text(h)})`))].slice(0, 3).join('; ') + ' — опечатка номера? (С-47)');
        for (const h of hits) {
          const t = at(h) <= 30 ? `⚠ в Arch14CZ тот же номер, другой возраст: ${age} ± ${err} — разобрать по первой публикации (С-47)`
            : `⚠ в Arch14CZ тот же номер у другой стоянки: ${r[zc.SiteName]}, ${age} ± ${err} — опечатка номера? (С-47)`;
          const n = normLab(h.lab), was = CONFLICT.get(n);
          CONFLICT.set(n, was && !was.includes(t) ? was + ' · ' + t : t);
        }
        stats.arch14czConflict++;
        for (const h of here) join1(r, h);
      } else {
        const cand = [-1, 0, 1].flatMap(x => A.get(age + x) || [])
          .filter(h => Math.abs(h.age - age) <= 1 && Math.abs(h.err - err) <= 1 && at(h) <= 30 && !labKeys(h.lab).some(k => own.has(k)));
        const nums = new Set(cand.map(h => labKeys(h.lab)[0]).filter(Boolean)), odd = age % 10 && err % 5;
        if (cand.length && nums.size <= 1 && (keys.length ? odd || cand.some(h => digitsAlike(lab, h.lab)) : cand.some(h => at(h) <= 3))) {
          join1(r, cand[0]); doubtAt(r, [cand[0]]); stats.arch14czDupNear++; continue;
        }
        if (cand.length) {
          note.push('возможно, та же дата: ' + cand.slice(0, 3).map(h => `${h.origin} ${h.lab || '—'} (${h.name})`).join(', ') + ' — не слито');
          stats.arch14czAmbig++;
        }
      }
      if (r[zc.Problem]) note.push('⚠ авторы базы: ' + short(r[zc.Problem], 90));
      if (r[zc.Culture]) note.push('культура: ' + short(r[zc.Culture], 60));
      if (r[zc.Context]) note.push('контекст: ' + short(r[zc.Context], 40));
      added.push({ sid: sid(r), d: { origin: 'Arch14CZ', lab: lab || '—', age, err, preset: null, lat, lon, name: r[zc.SiteName] || '?', country: 'Czechia, Arch14CZ',
        mat: [r[zc.Material], r[zc.Species]].filter(Boolean).join(', '), ref: r[zc.Reference] || '', note, key: '' } });
      stats.arch14cz++;
    }
    // the site: the p3k14c site this one shares dates with; else the same name (all the words) within 5 km; else its own
    const near = [];
    for (const l of L.values()) for (const h of l) if (h.lat > 48 && h.lat < 51.5 && h.lon > 11.5 && h.lon < 19.5) near.push(h);
    const keyOf = new Map(), all = n => words(n).sort().join(' ');
    for (const { sid: s, d } of added) {
      if (!keyOf.has(s)) {
        const m = [...(joins.get(s) || [])].sort((a, b) => b[1] - a[1])[0];
        const n = m ? null : near.filter(h => km(h.lat, h.lon, d.lat, d.lon) <= 5 && all(d.name) && all(h.name) === all(d.name)).sort((a, b) => km(a.lat, a.lon, d.lat, d.lon) - km(b.lat, b.lon, d.lat, d.lon))[0];
        keyOf.set(s, m ? m[0] : n ? n.key : 'Z:' + s);
      }
      d.key = keyOf.get(s);
      if (!d.key.startsWith('Z:') && !alike(d.key.split('|')[0], d.name)) d.note.push('в Arch14CZ — «' + short(d.name, 50) + '»');   // p3k14c has it under another name
    }
    for (const { d } of added) { extra.push(d); add(d.lab, d.age, d.err, d.lat, d.lon, d.key, d.name); }   // the inventory is checked against them too
  }

  // ---- the inventory ----
  if (useOpis) {
    const seen = new Set(), doubts = [];
    for (const f of inv) {
      const g = h => (f[I[h]] || '').trim();
      const ds = g('Дата как в источнике'), vb = g('В базе'), labRaw = g('Лаб. номер');
      const cal = calOf(g('Калиброванная, до н. э.'));
      const k = labKey(labRaw), ae = ageErr(ds), own = coordsOf(g('Район'));
      const hits = k ? byLab.get(k) || [] : [];
      // «место неточно» with our own coordinates: move the base date
      if (k && own && /место неточно/.test(vb) && hits.length && !MOVE.has(k)) { MOVE.set(k, own); stats.moved++; }
      const doubt = /⚠ LASOLES: [^;·]+/.exec(g('Оценка'));   // before the row may be skipped (item С-47)
      if (doubt && k && ae) doubts.push([k, ae[0], doubt[0].trim()]);
      if (vb.startsWith('= база')) continue;
      if (!cal) continue;
      if (SKIP.test(g('Оценка'))) { stats.opisSkip++; continue; }
      const all = agesErr(ds), group = all.length > 1 && !/в источнике[^)]*5730/.test(ds) || /±.*…|…\s*\d[\d\s]*±/.test(ds);
      const errata = /ошибка базы/.test(vb);
      // a group row whose lab numbers are all in the base with these values: the base has the dates
      if (group && !errata) {
        const ks = labRaw.split(/[;,]/).map(labKey).filter(Boolean);
        if (ks.length && ks.every(q => (byLab.get(q) || []).some(h => all.some(x => Math.abs(h.age - x[0]) <= 1)))) { stats.opisDup++; continue; }
      }
      if (hits.length && !errata && (!ae || hits.some(h => Math.abs(h.age - ae[0]) <= 1 && Math.abs(h.err - ae[1]) <= 1))) { stats.opisDup++; continue; }
      const id = k || g('Стоянка, слой') + '|' + ds;
      if (seen.has(id)) { stats.opisDup++; continue; }
      seen.add(id);
      const name = (firstPart(g('Стоянка, слой')) || '?').trim();
      let lat = NaN, lon = NaN, key; const note = [];
      if (own) { [lat, lon] = own; }
      else if (hits.length) {   // the same number is not enough: the same age or a kin name too (item С-53)
        const h = hits.find(h => all.some(x => Math.abs(h.age - x[0]) <= 1) || kin(name, h.name));
        if (h) { ({ lat, lon, key } = h); note.push('место — по базе'); }
        else { stats.opisAlien++; note.push(`место базы не взято: этот номер там у «${short(hits[0].name || '?', 40)}», возраст другой`); }
      }
      if (own && !k && ae && (group ? all : [ae]).every(x => sameValNear(x[0], x[1], lat, lon))) { stats.opisDup++; continue; }
      if (errata) note.push('ошибка базы — верная дата (опись)');
      else if (/расхождение с базой/.test(vb)) note.push('расхождение с базой');
      if (/место неточно/.test(vb) && !own) note.push('⚠ место неточно (опись)');
      if (/OSL|ОСЛ|\bTL\b/.test(ds)) note.push('OSL/TL');
      if (group) { note.push('⚠ сводная строка'); stats.opisGroup++; }
      else if (!ae && !k) { note.push('по автору — без ± и номера'); stats.opisAuthor++; }
      const [a, b] = cal;
      const old = toBP(Math.min(a, b)), young = toBP(Math.max(a, b));
      const med = /^-?\d+$/.test(g('Медиана')) ? toBP(Number(g('Медиана'))) : Math.round((old + young) / 2);
      if (!isFinite(lat)) stats.opisNoPlace++;
      if (!key) key = isFinite(lat) ? (byCell.get(lat.toFixed(2) + '|' + lon.toFixed(2)) || 'O:' + siteKey(name, lat, lon)) : 'O:' + name + '|—';
      extra.push({ origin: 'опись', lab: labRaw || '—', age: ae ? ae[0] : NaN, err: ae ? ae[1] : NaN, dateText: ds,
        preset: { median: med, young, old, ranges: [[young, old]] }, lat, lon, name, country: 'опись',
        area: g('Район'), mat: g('Материал'), ref: g('Источник'), note, key });
      stats.opis++;
    }
    for (const [k, age, text] of doubts) {
      let n = 0;
      for (const d of extra) if (d.origin !== 'опись' && Math.abs(d.age - age) <= 1 && labKey(d.lab) === k) { d.note.push(text); n++; }
      if (base.some(r => r.length >= H.length && Math.abs(+r[col.Age] - age) <= 1 && labKey(r[col.LabID]) === k)) { CONFLICT.set(k, CONFLICT.has(k) ? CONFLICT.get(k) + ' · ' + text : text); n++; }
      if (n) stats.doubts++; else stats.doubtsLost.push(k);
    }
  }
  try { mkdirSync(dirname(CACHE), { recursive: true }); writeFileSync(CACHE, JSON.stringify({ stamp, extra, move: [...MOVE], conflict: [...CONFLICT], stats })); } catch { /* read-only: no cache */ }
  return { base, col, extra, ERRATA, PLACE, MOVE, CONFLICT, stats };
}

// ---------- the bases of the list local-bases.tsv: local ones and open ones (items С-45, С-49, С-50) ----------
const readTSV = f => {   // a table with a header -> objects; «#» lines are comments
  const ls = readFileSync(f, 'utf8').replace(/^\ufeff/, '').split('\n').map(l => l.replace(/\r$/, '')).filter(l => l.trim() && !l.startsWith('#'));
  const h = (ls.shift() || '').split('\t');
  return ls.map(l => { const c = l.split('\t'); return Object.fromEntries(h.map((k, i) => [k, (c[i] || '').trim()])); });
};
// Keys of one lab number written in several ways: «Lyon-7652 SacA-22613» -> LYON-7652, SACA-22613; «A=B» — A;
// «A + B», «?», «*», no digits — none. The same — lab_keys() in tools/opis_common.py.
export function labKeys(v) {
  let s = String(v || '').toUpperCase().replace(/[‐‑–—−]/g, '-').replace(/\u00a0/g, ' ').trim().split(/\s*\(?=/)[0];
  if (/[+?*]/.test(s)) return [];
  const out = new Set();
  for (let c of [s, ...s.split(/[,;/()]|\s+(?=[A-ZА-ЯЁІ]{2,})/)]) {
    if (/[А-ЯЁІ]/.test(c) && ONE_LAB.test(c)) { const t = /[A-Z]/.test(c.match(/^\D*/)[0]) ? LOOK : CYR; c = [...c].map(x => t[x] ?? CYR[x] ?? x).join(''); }
    const g = c.match(/[A-Z]+|\d+/g) || [];
    if (g.some(x => /\d/.test(x)) && g.some(x => /\D/.test(x))) out.add(g.map(x => (/\d/.test(x) ? x.replace(/^0+(?=\d)/, '') : x)).join('-'));
  }
  return [...out];
}
// Site names compared as Latin words of 4+ letters (Cyrillic — transliterated), generic words aside
const GENERIC = new Set('cave tell hoyuk huyuk tepe magoula magula pestera peshtera grad gradina ostrov ostrovul site north south east west cemetery sloi sloy layer level'.split(' '));
const words = s => [...String(s || '').toUpperCase()].map(c => CYR[c] ?? c).join('').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/ı/g, 'i')
  .split(/[^a-z]+/).filter(w => w.length >= 4 && !GENERIC.has(w));
function ratio(a, b) {   // 1 − edit distance / length
  let p = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = q; }
  return 1 - p[b.length] / Math.max(a.length, b.length);
}
// two lab numbers with one digit different or two digits swapped: Poz-22383 / Poz-23383 (item С-46)
const digitsAlike = (a, b) => {
  const [x, y] = [a, b].map(s => (String(s || '').match(/\d+/g) || []).pop() || '');
  if (x.length !== y.length || x.length < 4) return false;
  const d = [...x].map((c, i) => i).filter(i => x[i] !== y[i]);
  return d.length === 1 || d.length === 2 && x[d[0]] === y[d[1]] && x[d[1]] === y[d[0]];
};
const alike = (a, b) => words(a).some(u => words(b).some(v => ratio(u, v) >= 0.7));
// names of one point that may be one site: a common word, or one inside the other («SHM-1» — «Hergla (SHM-1)»); item С-52
const flatName = s => [...String(s || '').toUpperCase()].map(c => CYR[c] ?? c).join('').normalize('NFD').toLowerCase().replace(/[^a-z0-9]+/g, '');
// the consonants of a name, one letter for the ways a sound is spelled: «Энни-Лейк» = «Annie Lake», «Джейтун» = «Jeitun»
const bones = s => flatName(String(s || '').replace(/\(.*?\)/g, '')).replace(/chzh|dzh|dj|zh|j/g, 'J').replace(/kh/g, '').replace(/sh|ch|ts|z/g, 's').replace(/ph/g, 'f').replace(/[cqgx]/g, 'k').replace(/w/g, 'v')
  .replace(/[aeiouyh]/g, '').replace(/\d+/g, '').replace(/(.)\1+/g, '$1');
export const kin = (a, b) => {
  const [x, y] = [flatName(a), flatName(b)].sort((p, q) => p.length - q.length), [u, v] = [bones(a), bones(b)];
  return x.length >= 3 && y.includes(x) || alike(a, b) || u.length >= 3 && u === v;
};
// one site under two spellings: every word of the shorter name is in the longer one («Karanovo» — «Tell
// Karanovo»; «Drama-Gerena» and «Drama-Merdzumekja» — two sites)
const sameSite = (a, b) => { let [u, v] = [words(a), words(b)]; if (u.length > v.length) [u, v] = [v, u];
  return u.length ? u.every(x => v.some(y => ratio(x, y) >= 0.7)) : String(a).trim().toLowerCase() === String(b).trim().toLowerCase(); };

function addListed(r, openOnly) {
  if (!existsSync(LOCAL_LIST)) return r;
  const list = readTSV(LOCAL_LIST).filter(b => !openOnly || b['Открытая'] === 'да').map(b => ({ label: b['Метка'], cite: b['Кратко'], open: b['Открытая'] === 'да', file: join(DIR, '..', '..', ...b['Файл'].split('/')) }));
  const absent = list.filter(b => !existsSync(b.file)), have = list.filter(b => existsSync(b.file));
  if (absent.length && !process.env.C14_LOCAL_WARNED) {
    console.error(`⚠ Местные базы дат не подключены — нет файла: ${absent.map(b => b.label).join(', ')} (Sources/Databases/local/; как получить — tools/c14-data/README.md). Работаю без них.`);
    process.env.C14_LOCAL_WARNED = '1';   // said once: the scripts that run c14.mjs many times pass it on
  }
  if (!have.length) return r;
  const CACHE_FILE = openOnly ? LISTED_OPEN_CACHE : LOCAL_CACHE;
  const put = c => {
    const back = d => { for (const k of ['lat', 'lon']) if (d[k] === null) d[k] = NaN; return d; };
    for (const [i, t] of c.marks) r.extra[i] = { ...r.extra[i], note: [...r.extra[i].note, t] };
    for (const [i, lat, lon, key, t] of c.places) r.extra[i] = { ...r.extra[i], lat, lon, key, note: [...r.extra[i].note, t] };   // item С-51
    for (const [k, t] of c.conflict) r.CONFLICT.set(k, r.CONFLICT.has(k) ? r.CONFLICT.get(k) + ' · ' + t : t);
    for (const [k, t] of c.hints) r.HINTS.set(k, r.HINTS.has(k) ? r.HINTS.get(k) + ' · ' + t : t);
    for (const d of c.dates) r.extra.push(back(d));
    Object.assign(r.stats, { local: c.stats });
    r.locals = have.map(b => ({ label: b.label, cite: b.cite, open: b.open, dates: c.stats[b.label].used }));
    return r;
  };
  const stamp = [...['p3k14c.csv.gz', 'nerd.csv.gz', 'china.csv.gz', 'arch14cz.csv.gz'].map(f => join(DIR, f)), INV, SELF, LOCAL_LIST, SITE_COORDS, ...have.map(b => b.file)]
    .map(f => (existsSync(f) ? statSync(f).mtimeMs + ':' + statSync(f).size : '—')).join(';');
  try { const c = JSON.parse(readFileSync(CACHE_FILE, 'utf8')); if (c.stamp === stamp) return put(c); } catch { /* no cache yet */ }

  // what is known already: lab key -> [{ age, err, lat, lon, key, name, origin, i, skip }]
  const { base, col, extra } = r, H = Object.keys(col).length;
  const L = new Map(), byCell = new Map();
  const known = (lab, d) => { for (const k of labKeys(lab)) { if (!L.has(k)) L.set(k, []); L.get(k).push(d); } };
  const cell = (lat, lon) => lat.toFixed(2) + '|' + lon.toFixed(2);
  const site = (lat, lon, key, name) => { const c = cell(lat, lon); if (!byCell.has(c)) byCell.set(c, new Map()); if (!byCell.get(c).has(key)) byCell.get(c).set(key, name); };
  for (const b of base) {
    if (b.length < H) continue;
    const lat = +b[col.Lat], lon = +b[col.Long], key = (b[col.SiteName] || '?') + '|' + cell(lat, lon);
    site(lat, lon, key, b[col.SiteName] || '?');
    known(b[col.LabID], { age: +b[col.Age], err: +b[col.Error], lat, lon, key, name: b[col.SiteName] || '?', lab: b[col.LabID], origin: 'p3k14c' });
  }
  extra.forEach((d, i) => {
    if (d.origin === 'опись') return;   // the inventory — row by row, below
    known(d.lab, { ...d, i });
  });
  for (const d of extra) if (isFinite(d.lat)) site(d.lat, d.lon, d.key, d.name);
  // NERD and the Chinese databank: also the dates dropped as repeats and the second lab numbers
  for (const [f, labs, a, e, la, lo, n, o] of [['nerd.csv.gz', ['LabID', 'OthLabID'], 'CRA', 'Error', 'Latitude', 'Longitude', 'SiteName', 'NERD'], ['china.csv.gz', ['LabID'], 'Age', 'Error', 'Lat', 'Long', 'SiteName', 'China']]) {
    const R = parseCSV(gunzipSync(readFileSync(join(DIR, f))).toString('utf8')); const h = R.shift(), c = Object.fromEntries(h.map((x, i) => [x, i]));
    for (const x of R) if (x.length >= h.length && +x[c[a]] > 0) for (const l of labs) known(x[c[l]], { age: +x[c[a]], err: +x[c[e]], lat: +x[c[la]], lon: +x[c[lo]], name: x[c[n]], lab: x[c[l]], origin: o, repeat: true });
  }
  // the inventory: every row, the rejected ones and «= база» too
  const byName = new Map(extra.map((d, i) => [d, i]).filter(([d]) => d.origin === 'опись').map(([d, i]) => [d.lab + '|' + d.dateText + '|' + d.name, i]));
  const noLab = new Map(), all = new Map();   // «age|error» -> rows without a lab number / all rows
  for (const f of readTSV(INV)) {
    const ae = ageErr(f['Дата как в источнике']), name = (firstPart(f['Стоянка, слой']) || '?').trim(), at = coordsOf(f['Район']);
    // a group row (several dates in one cell): its numbers count as known whatever the age
    const group = agesErr(f['Дата как в источнике']).length > 1 && !/в источнике[^)]*5730/.test(f['Дата как в источнике']);
    const d = { age: ae && !group ? ae[0] : NaN, err: ae ? ae[1] : NaN, lat: at ? at[0] : NaN, lon: at ? at[1] : NaN, name, lab: f['Лаб. номер'], origin: 'опись',
      i: byName.get((f['Лаб. номер'] || '—') + '|' + f['Дата как в источнике'] + '|' + name), skip: SKIP.test(f['Оценка']) };
    if (d.i !== undefined) d.key = extra[d.i].key;
    known(d.lab, d);
    if (ae) { const v = ae.join('|'); if (!all.has(v)) all.set(v, []); all.get(v).push(d);
      if (!labKeys(d.lab).length) { if (!noLab.has(v)) noLab.set(v, []); noLab.get(v).push(d); } }
  }
  // joins a site of the open sources: the same point AND the same name (wrong base points are common)
  const siteAt = (lat, lon, name) => ([...(byCell.get(cell(lat, lon)) || [])].find(([, n]) => sameSite(n, name)) || ['L:' + name + '|' + cell(lat, lon)])[0];
  const near = (a, b) => (isFinite(a.lat) && isFinite(b.lat) && km(a.lat, a.lon, b.lat, b.lon) <= 30) || alike(a.name, b.name);

  const places = new Map(existsSync(SITE_COORDS) ? readTSV(SITE_COORDS).filter(p => p['Широта'] && p['Долгота']).map(p => [p['База'] + '|' + p['Стоянка'], [+p['Широта'], +p['Долгота']]]) : []);
  const out = { stamp, dates: [], conflict: [], marks: [], hints: [], places: [], stats: {} };
  for (const b of have) {
    const st = out.stats[b.label] = { rows: 0, used: 0, inOpen: 0, inOpis: 0, rejected: 0, combined: 0, conflict: 0, skip: 0, noPlace: 0, placed: 0 };
    const rows = readTSV(b.file);
    const own = new Set(rows.flatMap(f => labKeys(f['Лаб. номер'])));
    const added = [], toPlace = new Map();
    // the inventory has this very date but no place for it: the base's place (item С-51); set after the loop
    const place = (me, hs) => { if (isFinite(me.lat)) for (const h of hs) if (h.origin === 'опись' && h.i !== undefined && !isFinite(h.lat) && !isFinite(extra[h.i].lat) && !toPlace.has(h.i) && !extra[h.i].note.some(n => n.includes('место неточно'))) toPlace.set(h.i, { h, me }); };
    // items С-49, С-50: a base with rows «= база: <base> <lab number>» also tells the culture and remarks about
    // dates others have (HINTS, marks), and its site joins the site it shares such dates with (as Arch14CZ)
    const rich = rows.some(f => f['В базе'].startsWith('= база')), joins = new Map(), told2 = new Set();
    const tell = (f, me, hs) => {
      if (!rich) return;
      const t = [f['Культура'] && `культура [${b.label}]: ` + short(f['Культура'], 70), f['Оценка'] && short(f['Оценка'], 110)].filter(Boolean).join(' · ');
      for (const h of hs) {
        if (h.repeat) continue;
        const id = h.origin === 'p3k14c' ? (normLab(h.lab) ? normLab(h.lab) + '|' + Math.round(h.age) : undefined) : h.i;
        if (t && id !== undefined && !told2.has(id + t)) { told2.add(id + t); out[typeof id === 'number' ? 'marks' : 'hints'].push([id, t]); }
        if (h.key && isFinite(h.lat) && isFinite(me.lat) && km(h.lat, h.lon, me.lat, me.lon) <= 30) { if (!joins.has(me.name)) joins.set(me.name, new Map()); const m = joins.get(me.name); m.set(h.key, (m.get(h.key) || 0) + 1); }
      }
    };
    for (const f of rows) {
      st.rows++;
      const ae = ageErr(f['Дата как в источнике']); if (!ae || SKIP.test(f['Оценка'])) { st.skip++; continue; }
      const [age, err] = ae, lab = f['Лаб. номер'], name = (firstPart(f['Стоянка, слой']) || '?').trim();
      if (lab.includes('+') && lab.split('+').some(p => labKeys(p).some(k => L.has(k) || own.has(k)))) { st.combined++; continue; }
      let [lat, lon] = places.get(b.label + '|' + name) || coordsOf(f['Район']) || [NaN, NaN];
      const me = { lat, lon, name }, keys = labKeys(lab);
      const eq = /^= база: \S+ (.+)$/.exec(f['В базе']);   // the open bases have this date
      const hits = [...new Set([...keys, ...(eq ? labKeys(eq[1]) : [])].flatMap(k => L.get(k) || []))];
      if (eq) { tell(f, me, hits.filter(h => Math.abs(h.age - age) <= 1)); st.inOpen++; continue; }
      if (hits.some(h => h.origin === 'опись' && h.skip)) { st.rejected++; continue; }
      const same = hits.filter(h => !isFinite(h.age) || Math.abs(h.age - age) <= 1);
      if (same.length) {
        const open = same.some(h => h.origin !== 'опись');
        tell(f, me, same); if (!open) place(me, same); st[open ? 'inOpen' : 'inOpis']++; continue;
      }
      const twin = ((keys.length ? noLab : all).get(age + '|' + err) || []).find(h => near(h, me));
      if (twin) { tell(f, me, [twin]); if (!twin.skip) place(me, [twin]); st[twin.skip ? 'rejected' : 'inOpis']++; continue; }
      const note = []; let key;
      if (hits.length) {
        st.conflict++;
        const here = hits.filter(h => near(h, me)), text = h => `${h.origin} ${Math.round(h.age)} ± ${Math.round(h.err)}`;
        note.push(here.length ? '⚠ тот же лаб. номер, другой возраст: ' + [...new Set(here.map(text))].join('; ') + ' — разобрать по первой публикации (С-45)'
          : '⚠ тот же лаб. номер у другой стоянки: ' + [...new Set(hits.map(h => `${h.name} (${text(h)})`))].slice(0, 3).join('; ') + ' — опечатка номера? (С-45)');
        const told = new Set();
        for (const h of hits) {
          const t = near(h, me) ? `⚠ в [${b.label}] тот же номер, другой возраст: ${age} ± ${err} — разобрать по первой публикации (С-45)`
            : `⚠ в [${b.label}] тот же номер у другой стоянки: ${name}, ${age} ± ${err} — опечатка номера? (С-45)`;
          const id = h.origin === 'p3k14c' || h.origin === 'NERD' ? normLab(h.lab) : h.i;
          if (id === undefined || told.has(id)) continue; told.add(id);
          if (typeof id === 'number') out.marks.push([id, t]); else out.conflict.push([id, t]);
        }
        if (!isFinite(lat) && here.length && isFinite(here[0].lat)) { ({ lat, lon } = here[0]); note.push('место — по той же дате: ' + here[0].origin); }
      }
      if (/^возможно, та же дата/.test(f['В базе'])) note.push(f['В базе']);
      if (lab.includes('+')) note.push('объединённая дата');
      if (f['Оценка']) note.push(short(f['Оценка'], 110));
      if (f['Культура']) note.push('культура: ' + short(f['Культура'], 40));
      if (isFinite(lat)) key = siteAt(lat, lon, name);
      else { key = 'L:' + b.label + '|' + name; st.noPlace++; }
      const cal = calOf(f['Калиброванная, до н. э.']), med = Number(f['Медиана']);
      const calib = cal ? { old: toBP(Math.min(...cal)), young: toBP(Math.max(...cal)), median: toBP(med) } : { old: age, young: age, median: age };
      added.push({ origin: b.label, local: !b.open, lab: lab || '—', age, err, preset: null, calib, lat, lon, name, country: f['Район'].split(', ').pop() + ', ' + b.label,
        mat: f['Материал'], ref: f['Источник'], note, key });
      st.used++;
    }
    const joined = name => [...(joins.get(name) || [])].sort((x, y) => y[1] - x[1])[0];
    for (const [i, { h, me }] of toPlace) {   // the date joins the site the base's own dates of this place go to
      const j = joined(me.name), key = j ? j[0] : siteAt(me.lat, me.lon, me.name);
      out.places.push([i, me.lat, me.lon, key, `место — по базе ${b.label}`]);
      Object.assign(h, { lat: me.lat, lon: me.lon, key }); st.placed++;   // the next base sees the place too
    }
    for (const d of added) {
      const j = isFinite(d.lat) && joined(d.name);
      if (j) { d.key = j[0]; const n = d.key.replace(/^[A-Z]:/, '').split('|')[0]; if (!alike(n, d.name)) d.note.push(`в ${b.label} — «${short(d.name, 50)}»`); }
      out.dates.push(d); known(d.lab, d);
    }   // the next local base is checked against this one
  }
  try { mkdirSync(dirname(LOCAL_CACHE), { recursive: true }); writeFileSync(CACHE_FILE, JSON.stringify(out)); } catch { /* read-only: no cache */ }
  return put(out);
}
