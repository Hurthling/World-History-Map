// =============================================================================
// c14-load.mjs — one source of radiocarbon dates for the project's scripts
// (items С-21, С-22, owner 08.12.2026; С-24, 09.12.2026). Used by tools/c14.mjs (and
// through it by check-anchors.mjs, zone-dates.mjs, "Claude outputs/c14-outside.mjs" etc.).
//
// Four sources, in this order (a later one never repeats an earlier one):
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
//   4. the date inventory (corrections/source-dates.tsv) — dates read in our own
//      sources: EVERY row with «Калиброванная, до н. э.» filled (item С-29, owner
//      16.12.2026: the default is «take») — with or without «A ± E» and a lab number,
//      the author's estimates and group rows too (the range is taken as it is: it was
//      computed when the row was written; a single year — a point). Dropped only:
//      «= база»; rows whose lab number(s) are in p3k14c / NERD / China with the same
//      value; rows marked «не в проверки: <reason>, <item>» in «Оценка». Such a date
//      without a measurement carries the note «по автору», a group row — «сводная
//      строка»: a group row that decides something goes to the owner (mark it or split it).
//      Site name: «Стоянка, слой» up to the first comma outside brackets (item С-28 п. 2(б)).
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
// p3k14c, NERD, the Chinese databank, the inventory or this file change.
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
 *   extra — NERD, China and inventory dates: { origin, lab, age, err, preset, lat, lon, name, country,
 *           mat, ref, note, key } (preset = { median, young, old } in cal BP for inventory dates);
 *   MOVE  — lab -> [lat, lon] (base date moved by «место неточно» with inventory coordinates);
 *   CONFLICT — lab -> ⚠ text: a p3k14c / NERD date whose lab number the Chinese databank has
 *           with another age (item С-24; both dates are shown until sorted out).
 */
export function loadDates(o = {}) {
  const useNerd = o.nerd !== false, useOpis = o.opis !== false, useChina = o.china !== false;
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
    opis: 0, opisNoPlace: 0, opisDup: 0, opisAuthor: 0, opisGroup: 0, opisSkip: 0, moved: 0 };
  const extra = [], MOVE = new Map(), CONFLICT = new Map();
  if (!useNerd && !useOpis && !useChina) return { base, col, extra, ERRATA, PLACE, MOVE, CONFLICT, stats };
  const stamp = [join(DIR, 'p3k14c.csv.gz'), join(DIR, 'nerd.csv.gz'), join(DIR, 'china.csv.gz'), INV, SELF].map(f => statSync(f).mtimeMs + ':' + statSync(f).size).join(';') + ';' + useNerd + useOpis + useChina;
  try {
    const c = JSON.parse(readFileSync(CACHE, 'utf8'));
    if (c.stamp === stamp) {
      for (const d of c.extra) { if (d.lat === null) d.lat = NaN; if (d.lon === null) d.lon = NaN; if (d.age === null) d.age = NaN; if (d.err === null) d.err = NaN; }
      return { base, col, extra: c.extra, ERRATA, PLACE, MOVE: new Map(c.move), CONFLICT: new Map(c.conflict || []), stats: c.stats };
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
    for (const d of added) { extra.push(d); add(d.lab, d.age, d.err, d.lat, d.lon, d.key); }   // the inventory is checked against them too
  }

  // ---- the inventory ----
  if (useOpis) {
    const seen = new Set();
    for (const f of inv) {
      const g = h => (f[I[h]] || '').trim();
      const ds = g('Дата как в источнике'), vb = g('В базе'), labRaw = g('Лаб. номер');
      const cal = calOf(g('Калиброванная, до н. э.'));
      const k = labKey(labRaw), ae = ageErr(ds), own = coordsOf(g('Район'));
      const hits = k ? byLab.get(k) || [] : [];
      // «место неточно» with our own coordinates: move the base date
      if (k && own && /место неточно/.test(vb) && hits.length && !MOVE.has(k)) { MOVE.set(k, own); stats.moved++; }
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
      else if (hits.length) { lat = hits[0].lat; lon = hits[0].lon; key = hits[0].key; note.push('место — по базе'); }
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
        mat: g('Материал'), ref: g('Источник'), note, key });
      stats.opis++;
    }
  }
  try { mkdirSync(dirname(CACHE), { recursive: true }); writeFileSync(CACHE, JSON.stringify({ stamp, extra, move: [...MOVE], conflict: [...CONFLICT], stats })); } catch { /* read-only: no cache */ }
  return { base, col, extra, ERRATA, PLACE, MOVE, CONFLICT, stats };
}
