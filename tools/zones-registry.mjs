// =============================================================================
// zones-registry.mjs — the zone registry: an inventory of our zones
// (owner decision 15.11; plan — docs/zones-registry.md, CLAUDE.md item 25).
//
// Two tables (TSV, UTF-8, open in Excel):
//   corrections/zones.tsv      — one row per zone: years of existence, predecessor,
//                                successor, status ("Зоны");
//   corrections/zone-maps.tsv  — one row per zone × map: rule id, name, area,
//                                outline, source of the area ("Зона на карте").
// The main data stays corrections/corrections.json; the registry describes it,
// and tools/check-zones.mjs compares the two at build time (warnings only).
//
// Usage:
//   node tools/zones-registry.mjs init [--out DIR]
//       build the first draft of both tables from corrections.json
//       (refuses to overwrite existing tables; --out writes elsewhere).
//   node tools/zones-registry.mjs add-missing
//       append "zone × map" rows for add-rules that are not in the registry yet
//       (key left empty when no zone with that NAME/AREA exists — fill it by hand).
//   node tools/zones-registry.mjs list FILE --tag "16.12, Азия-5000 чат 7" [--write] [--apply]
//       enter a ready list of records into zones.tsv (item С-27 п. 2(г)). Without --write only
//       shows what would change; any error — nothing is written. FILE: TSV, UTF-8, a header line,
//       then one record per line; columns in any order, only the needed ones:
//         Что   «новая» — new record; «дополнить» — add to an existing one;
//               «новая, не дубль» — new, although the registry has the same name;
//         key   and any columns of zones.tsv except «Карты».
//       «новая»: needs Название, Русское, Тип, Статус; the key must be free.
//       «дополнить»: an empty cell changes nothing; «Пункты», «Источник дат», «Предшественник»,
//       «Преемник» are added to what is there; «Примечание» goes to the end as « | [tag] text»;
//       («Источник дат» — the same way); years, their reliability and «Статус» are replaced (the old value is shown).
//       Without --apply (a chat of «разбор») records with status «стоит» / «снята» cannot be created
//       and a standing zone keeps its name, type and status — that is only for «применяй» (--apply;
//       «Карты» is then filled from zone-maps.tsv, so run it after add-missing and the keys).
//
// Linking one zone across maps (init): rules of different years are the same
// zone when they share NAME and AREA, or are linked by the outline file, by the
// rule id (m8-xxx → m6-xxx) or by a rule id named in "why" ("carried from map
// 8000 (m8-xxx)") and have the same NAME and AREA. If the names
// differ, the rules stay separate zones and the pair is reported as
// "disputed" — the owner decides (renamed zone or successor culture).
// Map 1 (-123000) is never linked to other maps.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CORR = path.join(ROOT, 'corrections');
export const ZONES_FILE = path.join(CORR, 'zones.tsv');
export const MAPS_FILE = path.join(CORR, 'zone-maps.tsv');
export const REGISTRY_YEARS = [-123000, -10000, -8000, -6000, -5000, -4000];

export const ZONE_COLS = ['key', 'Название', 'Русское', 'Тип', 'Начало', 'Начало — надёжность', 'Конец', 'Конец — надёжность',
  'Источник дат', 'Предшественник', 'Преемник', 'Статус', 'Карты', 'Пункты', 'Примечание'];
export const MAP_COLS = ['key', 'Карта', 'id правила', 'NAME', 'Русское', 'AREA', 'GROUP', 'Ареал', 'Контур', 'Файл контура',
  'Источник ареала', 'Карточка', 'Пункты'];

// ---- TSV helpers (no quoting: tabs and line breaks inside a value are replaced) ----
const clean = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
export function writeTsv(file, cols, rows) {
  const lines = [cols.join('\t'), ...rows.map(r => cols.map(c => clean(r[c])).join('\t'))];
  // BOM: Excel opens UTF-8 correctly; line ends — as the file already has (else git shows every line as changed)
  const eol = fs.existsSync(file) && !fs.readFileSync(file, 'utf8').includes('\r\n') ? '\n' : '\r\n';
  fs.writeFileSync(file, '﻿' + lines.join(eol) + eol);
}
export function readTsv(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const lines = text.split(/\r?\n/).filter(l => l.length);
  const cols = lines[0].split('\t');
  return lines.slice(1).map((l, i) => {
    const v = l.split('\t'), row = { _line: i + 2 };
    cols.forEach((c, j) => { row[c] = v[j] ?? ''; });
    return row;
  });
}

export function loadRules() {
  const rules = JSON.parse(fs.readFileSync(path.join(CORR, 'corrections.json'), 'utf8'));
  return rules.filter(r => r.action === 'add' && r.years.some(y => REGISTRY_YEARS.includes(y)));
}
function loadRu() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'translations', 'names', 'ru.json'), 'utf8')); } catch { return {}; }
}

// Queue item numbers mentioned in "why": 3-115, 6-166, 1-24, and bare numbers of map 10 000 ("item 26" → "п. 26")
export function itemsOf(why) {
  const out = [];
  for (const m of why.matchAll(/\b([136]-\d+)\b/g)) out.push(m[1]);
  for (const m of why.matchAll(/\bitems?\s+((?:(?:\d-)?\d+(?:\s*\([^)]*\))?\s*(?:,|and|…|\.\.\.)?\s*)+)/g)) {
    const list = m[1].replace(/\([^)]*\)/g, ' ');
    for (const n of list.matchAll(/(?<![\d-])(\d{1,3})(?![\d-])/g)) out.push(`п. ${n[1]}`);
  }
  return [...new Set(out)];
}

const slug = id => id.replace(/^m\d*[a-z]?-/, '');
const sameName = (a, b) => a.properties.NAME === b.properties.NAME && (a.properties.AREA || '') === (b.properties.AREA || '');

function zoneType(r) {
  const p = r.properties;
  if (r.years.includes(-123000)) return p.KIND === 'uninhabited' ? 'Не заселено' : 'ареал вида';
  if (/ice sheet/i.test(p.NAME)) return 'ледник';
  if (p.KIND === 'uninhabited' || /^Uninhabited/.test(p.NAME)) return 'Не заселено';
  if (p.AREA) return 'область группы';
  return 'культура';
}

function mapRow(r, year, key, ru) {
  const p = r.properties;
  const rus = [ru[p.NAME], p.AREA ? ru[p.AREA] : ''].filter(Boolean).join(' — ');
  return {
    key, 'Карта': year, 'id правила': r.id, NAME: p.NAME, 'Русское': rus, AREA: p.AREA || '', GROUP: p.GROUP || '',
    'Файл контура': `shapes/${r.shape}.geojson`, 'Карточка': p.NOTE || '', 'Пункты': itemsOf(r.why).join(', '),
  };
}

// ---- init: first draft of both tables ----
function init(outDir) {
  const zf = path.join(outDir, 'zones.tsv'), mf = path.join(outDir, 'zone-maps.tsv');
  if (fs.existsSync(zf) || fs.existsSync(mf)) {
    console.error(`${zf} or ${mf} already exists — init does not overwrite. Use add-missing.`);
    process.exit(1);
  }
  const rules = loadRules(), ru = loadRu();
  const byId = new Map(rules.map(r => [r.id, r]));
  const parent = new Map(rules.map(r => [r.id, r.id]));
  const find = x => (parent.get(x) === x ? x : find(parent.get(x)));
  const union = (a, b) => parent.set(find(a), find(b));
  const disputed = [];
  const isMap1 = r => r.years.includes(-123000);
  const disjoint = (a, b) => !a.years.some(y => b.years.includes(y));

  // candidate links between rules of different years
  const cand = [];
  const byShape = new Map();
  for (const r of rules) { if (!byShape.has(r.shape)) byShape.set(r.shape, []); byShape.get(r.shape).push(r); }
  for (const list of byShape.values())
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) cand.push([list[i], list[j], 'контур']);
  for (const r of rules)
    for (const m of r.why.matchAll(/\b(m\d*[a-z]?-[a-z0-9-]+[a-z0-9])/g))
      if (byId.has(m[1]) && m[1] !== r.id) cand.push([r, byId.get(m[1]), 'перенос']);
  const bySlug = new Map(); // m2d-yenisei, m8-yenisei, m6-yenisei — one lineage of rules
  for (const r of rules) { const k = slug(r.id); if (!bySlug.has(k)) bySlug.set(k, []); bySlug.get(k).push(r); }
  for (const list of bySlug.values())
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) cand.push([list[i], list[j], 'id правила']);
  const byName = new Map();
  for (const r of rules) {
    const k = `${r.properties.NAME}::${r.properties.AREA || ''}`;
    if (!byName.has(k)) byName.set(k, []); byName.get(k).push(r);
  }
  for (const list of byName.values())
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) cand.push([list[i], list[j], 'имя']);

  const seen = new Set();
  for (const [a, b, how] of cand) {
    if (isMap1(a) || isMap1(b)) continue;
    // same NAME and AREA: one zone, also on the same map (several outline pieces of one culture)
    if (sameName(a, b)) { union(a.id, b.id); continue; }
    if (!disjoint(a, b)) continue;
    const k = [a.id, b.id].sort().join('|');
    if (!seen.has(k)) { seen.add(k); disputed.push({ a, b, how }); }
  }

  // clusters → keys (slug of the earliest rule; unique)
  const clusters = new Map();
  for (const r of rules) { const c = find(r.id); if (!clusters.has(c)) clusters.set(c, []); clusters.get(c).push(r); }
  const keyOf = new Map(), used = new Set();
  const minYear = r => Math.min(...r.years);
  for (const list of clusters.values()) {
    list.sort((x, y) => minYear(x) - minYear(y) || x.id.localeCompare(y.id));
    let k = slug(list[0].id);
    if (used.has(k)) k = isMap1(list[0]) ? `${k}-123k` : `${k}-2`;
    while (used.has(k)) k += 'x';
    used.add(k);
    for (const r of list) keyOf.set(r.id, k);
  }

  // rows
  const mapRows = [], zoneRows = [];
  for (const r of rules) for (const y of [...r.years].filter(y => REGISTRY_YEARS.includes(y)).sort((a, b) => a - b))
    mapRows.push(mapRow(r, y, keyOf.get(r.id), ru));
  mapRows.sort((a, b) => a.key.localeCompare(b.key) || a['Карта'] - b['Карта']);
  for (const list of clusters.values()) {
    const latest = list[list.length - 1], p = latest.properties;
    const names = [...new Set(list.map(r => r.properties.AREA ? `${r.properties.NAME} — ${r.properties.AREA}` : r.properties.NAME))];
    const years = [...new Set(list.flatMap(r => r.years))].filter(y => REGISTRY_YEARS.includes(y)).sort((a, b) => a - b);
    zoneRows.push({
      key: keyOf.get(latest.id), 'Название': names.reverse().join('; '),
      'Русское': [loadRu()[p.NAME], p.AREA ? loadRu()[p.AREA] : ''].filter(Boolean).join(' — '),
      'Тип': zoneType(latest), 'Статус': 'стоит', 'Карты': years.join(', '),
      'Пункты': [...new Set(list.flatMap(r => itemsOf(r.why)))].join(', '),
    });
  }
  zoneRows.sort((a, b) => a.key.localeCompare(b.key));
  writeTsv(zf, ZONE_COLS, zoneRows);
  writeTsv(mf, MAP_COLS, mapRows);
  const dis = disputed.map(({ a, b, how }) =>
    `${keyOf.get(a.id)}\t${a.years.join(',')}\t${a.properties.NAME}${a.properties.AREA ? ' — ' + a.properties.AREA : ''}\t` +
    `${keyOf.get(b.id)}\t${b.years.join(',')}\t${b.properties.NAME}${b.properties.AREA ? ' — ' + b.properties.AREA : ''}\t${how}`);
  fs.writeFileSync(path.join(outDir, 'zones-disputed.tsv'), '﻿' + ['key A\tкарты A\tимя A\tkey B\tкарты B\tимя B\tсвязь', ...dis].join('\r\n') + '\r\n');
  console.log(`zones: ${zoneRows.length}, zone × map: ${mapRows.length}, disputed links: ${disputed.length} (zones-disputed.tsv)`);
}

// ---- add-missing: append rows for rules not yet in the registry ----
function addMissing() {
  const rules = loadRules(), ru = loadRu();
  const maps = readTsv(MAPS_FILE);
  const have = new Set(maps.map(m => `${m['id правила']}|${m['Карта']}`));
  const keyByName = new Map(maps.filter(m => m.key).map(m => [`${m.NAME}::${m.AREA}`, m.key]));
  const added = [];
  for (const r of rules) for (const y of r.years.filter(y => REGISTRY_YEARS.includes(y))) {
    if (have.has(`${r.id}|${y}`)) continue;
    added.push(mapRow(r, y, keyByName.get(`${r.properties.NAME}::${r.properties.AREA || ''}`) || '', ru));
  }
  if (!added.length) { console.log('registry is complete — nothing to add'); return; }
  const all = [...maps, ...added];
  writeTsv(MAPS_FILE, MAP_COLS, all);
  for (const a of added) console.log(`added: ${a['id правила']} ${a['Карта']} → key ${a.key || '(empty — fill in, and add the zone to zones.tsv)'}`);
}

// ---- list: enter a ready list of records into zones.tsv (С-27 п. 2(г)) ----
const TYPES = ['культура', 'область группы', 'памятник', 'ареал вида', 'Не заселено', 'область (местные комплексы)', 'ледник',
  'группа', 'возможная группа', 'фаза', 'комплекс', 'традиция'];
const RELIABILITY = ['по датам', 'по автору', 'не позже', 'не раньше', 'неизвестно', 'наводка (таблица модели)', 'по модели', 'по таблице',
  'одна дата', 'по горизонту'];
const STATUSES = ['стоит', 'на проверку', 'между картами', 'на будущую карту', 'снята'];
const APPLY_ONLY = ['стоит', 'снята'];
const norm = s => String(s ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\([^)]*\)/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const linksOf = s => [...String(s ?? '').matchAll(/→\s*([a-z0-9][a-z0-9-]*)/g)].map(m => m[1]);
const splitItems = s => clean(s).split(/\s*,\s*/).filter(Boolean);

export function applyList(zones, maps, rows, { tag, apply = false }) {
  const errors = [], hints = [], report = [];
  const byKey = new Map(zones.map(z => [z.key, z]));
  const newKeys = new Set(rows.filter(r => /^новая/.test(r['Что'])).map(r => r.key));
  const names = new Map(); // normalized name → keys
  const addName = (z) => { for (const c of ['Название', 'Русское']) for (const n of String(z[c] ?? '').split(';')) { const k = norm(n); if (k) { if (!names.has(k)) names.set(k, new Set()); names.get(k).add(z.key); } } };
  zones.forEach(addName);
  const freq = new Map(); // how many zones use a word — rare shared words hint at a double
  const wordsOf = z => new Set(norm(`${z['Название']} ${z['Русское']}`).split(' ').filter(w => w.length >= 5));
  for (const z of zones) for (const w of wordsOf(z)) freq.set(w, (freq.get(w) ?? 0) + 1);

  for (const r of rows) {
    const at = `строка ${r._line} (${r.key || 'без key'})`, err = m => errors.push(`${at}: ${m}`);
    const isNew = /^новая/.test(r['Что']);
    if (!['новая', 'новая, не дубль', 'дополнить'].includes(r['Что'])) { err(`«Что» = «${r['Что']}» — нужно «новая», «новая, не дубль» или «дополнить»`); continue; }
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.key)) { err('key — только латиница в нижнем регистре, цифры и дефис'); continue; }
    if (r['Карты']) err('«Карты» в списке не пишем: их даёт zone-maps.tsv');
    const old = byKey.get(r.key);
    if (isNew && old) { err(`такой key уже есть: «${old['Русское'] || old['Название']}», ${old['Статус']} — «дополнить» или другой key`); continue; }
    if (!isNew && !old) { err('такого key в реестре нет — опечатка или «новая»'); continue; }

    // values
    for (const c of ['Начало', 'Конец']) {
      if (r[c] && !/^-?\d{1,6}$/.test(r[c])) err(`«${c}» = «${r[c]}» — нужен год числом (до н. э. — с минусом)`);
      const rel = r[`${c} — надёжность`];
      if (rel && !RELIABILITY.includes(rel)) err(`«${c} — надёжность» = «${rel}» — нет в списке: ${RELIABILITY.join(' / ')}`);
      if (r[c] && !rel && (isNew || !old[`${c} — надёжность`] || old[`${c} — надёжность`] === 'неизвестно')) err(`«${c}» без надёжности`);
      if (r[c] && rel === 'неизвестно') err(`«${c}» — год есть, а надёжность «неизвестно»`);
    }
    if (r['Тип'] && !TYPES.includes(r['Тип'])) err(`«Тип» = «${r['Тип']}» — нет в списке: ${TYPES.join(' / ')}`);
    if (r['Статус'] && !STATUSES.includes(r['Статус'])) err(`«Статус» = «${r['Статус']}» — нет в списке: ${STATUSES.join(' / ')}`);
    for (const c of ['Предшественник', 'Преемник']) for (const k of linksOf(r[c])) {
      if (k === r.key) err(`«${c}» — ссылка на себя`);
      else if (!byKey.has(k) && !newKeys.has(k)) err(`«${c}»: «→ ${k}» — такого key нет ни в реестре, ни в списке`);
    }
    // without «применяй»: no standing zones, a standing zone keeps its face
    if (!apply) {
      if (isNew && APPLY_ONLY.includes(r['Статус'])) err(`статус «${r['Статус']}» — только при «применяй» (--apply)`);
      if (!isNew && r['Статус'] && r['Статус'] !== old['Статус'] && (APPLY_ONLY.includes(r['Статус']) || APPLY_ONLY.includes(old['Статус'])))
        err(`статус «${old['Статус']}» → «${r['Статус']}» — только при «применяй» (--apply)`);
      if (!isNew && old['Статус'] === 'стоит') for (const c of ['Название', 'Русское', 'Тип'])
        if (r[c] && clean(r[c]) !== old[c]) err(`«${c}» стоящей зоны меняется только при «применяй» (--apply)`);
    }

    const stamp = t => (t ? (/^\[/.test(t) ? t : `[${tag}] ${t}`) : '');
    let z;
    if (isNew) {
      for (const c of ['Название', 'Русское', 'Тип', 'Статус']) if (!r[c]) err(`«${c}» пусто`);
      const same = new Set();
      for (const c of ['Название', 'Русское']) for (const n of String(r[c] ?? '').split(';')) for (const k of names.get(norm(n)) ?? []) same.add(k);
      if (same.size && r['Что'] !== 'новая, не дубль') err(`такое же название уже у ${[...same].join(', ')} — «дополнить» ту запись, а если это другая культура — «новая, не дубль»`);
      const mine = wordsOf(r), like = [];
      for (const o of zones) { const w = [...wordsOf(o)].filter(x => mine.has(x) && freq.get(x) <= 3); if (w.length && !same.has(o.key)) like.push(`${o.key} («${o['Русское'] || o['Название']}», ${o['Статус']}; общее: ${w.join(', ')})`); }
      if (like.length) hints.push(`${at}: похожие записи — проверь, не дубль ли: ${like.slice(0, 5).join('; ')}${like.length > 5 ? ` … ещё ${like.length - 5}` : ''}`);
      z = Object.fromEntries(ZONE_COLS.map(c => [c, clean(r[c])]));
      for (const c of ['Начало — надёжность', 'Конец — надёжность']) if (!z[c]) z[c] = 'неизвестно';
      z['Примечание'] = stamp(z['Примечание']);
      zones.push(z); byKey.set(z.key, z); addName(z);
      report.push(`+ ${z.key} — ${z['Русское']} · ${z['Тип']} · ${z['Начало'] || '?'} … ${z['Конец'] || '?'} · ${z['Статус']}${z['Пункты'] ? ` · ${z['Пункты']}` : ''}`);
    } else {
      z = old; const ch = [];
      const set = (c, v) => { if (v && v !== z[c]) { ch.push(`${c}: «${z[c]}» → «${v}»`); z[c] = v; } };
      for (const c of ['Название', 'Русское', 'Тип', 'Начало', 'Начало — надёжность', 'Конец', 'Конец — надёжность', 'Статус']) set(c, clean(r[c]));
      const have = splitItems(z['Пункты']), add = splitItems(r['Пункты']).filter(x => !have.includes(x));
      if (add.length) { z['Пункты'] = [...have, ...add].join(', '); ch.push(`Пункты +${add.join(', ')}`); }
      for (const c of ['Источник дат', 'Предшественник', 'Преемник']) {
        const v = clean(r[c]); if (!v || z[c].includes(v)) continue;
        z[c] = !z[c] ? v : c === 'Источник дат' ? `${z[c]} | ${stamp(v)}` : `${z[c]}; ${v}`; ch.push(`${c} +«${v.slice(0, 70)}${v.length > 70 ? '…' : ''}»`);
      }
      const note = stamp(clean(r['Примечание']));
      if (note && !z['Примечание'].includes(note)) { z['Примечание'] = z['Примечание'] ? `${z['Примечание']} | ${note}` : note; ch.push('Примечание +'); }
      report.push(ch.length ? `~ ${z.key} (${z['Статус']}) — ${ch.join('; ')}` : `= ${z.key} — уже есть, без изменений`);
    }
    if (z['Начало'] && z['Конец'] && Number(z['Начало']) > Number(z['Конец'])) err(`«Начало» ${z['Начало']} позже, чем «Конец» ${z['Конец']}`);
    if (apply) {
      const on = [...new Set(maps.filter(m => m.key === z.key).map(m => Number(m['Карта'])))].sort((a, b) => a - b);
      if (z['Статус'] === 'стоит' && !on.length) err('статус «стоит», а строк «зона × карта» с этим key нет (сначала add-missing и key)');
      if (z['Статус'] !== 'стоит' && on.length) err(`зона есть на картах ${on.join(', ')}, а статус «${z['Статус']}»`);
      const v = on.join(', ');
      if (v !== z['Карты']) { report.push(`    ${z.key}: Карты «${z['Карты']}» → «${v}»`); z['Карты'] = v; }
    }
  }
  return { errors, hints, report };
}

function list(args) {
  const opt = { write: args.includes('--write'), apply: args.includes('--apply') };
  const ti = args.indexOf('--tag'); opt.tag = ti >= 0 ? args[ti + 1] : '';
  const file = args.find((a, i) => !a.startsWith('--') && (ti < 0 || i !== ti + 1));
  if (!file || !opt.tag || opt.tag.startsWith('--')) { console.log('usage: node tools/zones-registry.mjs list FILE --tag "16.12, Азия-5000 чат 7" [--write] [--apply]'); process.exit(1); }
  opt.tag = opt.tag.replace(/^\[|\]$/g, '');
  const rows = readTsv(file).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === '_line' ? v : clean(v)])));
  const unknown = Object.keys(rows[0] ?? {}).filter(c => !['_line', 'Что', ...ZONE_COLS].includes(c));
  if (!rows.length || unknown.length) { console.error(rows.length ? `неизвестные столбцы: ${unknown.join(', ')}; можно: Что, ${ZONE_COLS.join(', ')}` : 'список пуст'); process.exit(1); }
  const zones = readTsv(ZONES_FILE), maps = readTsv(MAPS_FILE);
  const { errors, hints, report } = applyList(zones, maps, rows, opt);
  console.log(report.join('\n'));
  if (hints.length) console.log('? ' + hints.join('\n? '));
  const n = c => report.filter(l => l.startsWith(c)).length;
  console.log(`итог: строк ${rows.length}; новых ${n('+')}, дополнено ${n('~')}, без изменений ${n('=')}, ошибок ${errors.length}`);
  if (errors.length) { console.error('! ' + errors.join('\n! ') + '\nничего не записано'); process.exit(1); }
  if (!opt.write) { console.log('пробный прогон — ничего не записано; записать: та же команда с --write'); return; }
  // only the rows of the list are rewritten: every other line stays byte for byte
  const text = fs.readFileSync(ZONES_FILE, 'utf8'), eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(eol), touched = new Set(rows.map(r => r.key)), line = z => ZONE_COLS.map(c => clean(z[c])).join('\t');
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  const byKey = new Map(zones.map(z => [z.key, z])), seen = new Set();
  const out = lines.map((l, i) => { const k = l.split('\t')[0]; if (!i || !touched.has(k)) return l; seen.add(k); return line(byKey.get(k)); });
  for (const r of rows) if (!seen.has(r.key)) { out.push(line(byKey.get(r.key))); seen.add(r.key); }
  fs.writeFileSync(ZONES_FILE, out.join(eol) + eol);
  console.log('записано: corrections/zones.tsv (проверка — node tools/check-zones.mjs)');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === 'init') init(rest[0] === '--out' ? path.resolve(rest[1]) : CORR);
  else if (cmd === 'add-missing') addMissing();
  else if (cmd === 'list') list(rest);
  else { console.log('usage: node tools/zones-registry.mjs init [--out DIR] | add-missing | list FILE --tag "…" [--write] [--apply]'); process.exit(1); }
}
