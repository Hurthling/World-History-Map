// =============================================================================
// build.mjs — historical maps from the registers (corrections/historical/).
//   node tools/historical/build.mjs [--pkg package]      preview, also of a package not applied yet
//   options: --reg registers, --out folder, --site data/index.json (or none), --simplify 8%
// Preview (default): everything is drawn, also rows not agreed or waiting for confirmation. Goes to
// "Claude outputs/historical/preview"; look at it with: node tools/serve.mjs --preview
// --publish — for the public site, called by tools/build-data.mjs only: just the periods of
// publish.json; rows waiting for confirmation do not act; rows not agreed, an unchecked modern base,
// unfinished territories, an undecided area at the threshold or an event of a map without its
// texts in both languages stop the build.
// Writes: borders/world_<year>.json, coast/land_hist_<period>.json, index-part.json, index.json (preview),
// historical-ru.json and historical-en.json (names, card texts, events of each map), colors.json, report.md, derived tables (event-maps, polity-maps, polity-events).
// Any error in the registers stops the build before maps are written (missing texts of an event — after them;
// the site is not touched either way: site.mjs copies the maps only when the whole build has passed).
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import * as topojson from 'topojson-client';
import { loadTables, toEngine, publishProblems, missingTexts, writeTsv } from './tables.mjs';
import { readShapes, simplify, joinParcels, obj } from './geometry.mjs';
import { buildHistory } from './history.mjs';
import { createFinder } from './shown.mjs';
import { THRESHOLD, RESERVED } from './engine.mjs';
import { pickColours } from './pick-colours.mjs';
import { ROOT, REG, CACHE, PREVIEW, arg, naturalEarth } from './paths.mjs';
import { TEXTS, readPublish, mergeYears } from './site.mjs';

const PUBLISH = process.argv.includes('--publish'), T0 = Date.now();
const reg = arg('reg') || REG, pkg = arg('pkg'), out = arg('out') || PREVIEW, SIMPLIFY = arg('simplify') || '8%';
const cacheDir = path.join(CACHE, PUBLISH ? 'periods-site' : 'periods'), site = arg('site') || path.join(ROOT, 'data', 'index.json');
if (pkg && !fs.existsSync(pkg)) { console.error(`СТОП: нет папки пакета ${pkg}`); process.exit(1); }
if (PUBLISH && pkg) { console.error('СТОП: на сайт идут только реестры, пакет сначала применяют'); process.exit(1); }
const neText = naturalEarth(), ne = JSON.parse(neText).features;
const unit = new Map(ne.map(f => [f.properties.GU_A3, f]));
const { t, touched, errors } = loadTables(reg, pkg);
const data = toEngine(t, unit, { publish: PUBLISH }); errors.push(...data.errors);

// Coverage: every unit belongs to one territory of the table; periods are its column names
const cols = Object.keys(t.coverage[0] || {}), done = ['проверено', 'изменений нет'];
const allPeriods = cols.filter(c => /^-?\d+–-?\d+$/.test(c)).map(c => ({ name: c, hi: +c.split('–')[0], lo: +c.split('–')[1] }));
const inWork = allPeriods.filter(p => t.coverage.some(r => r[p.name] && r[p.name] !== 'есть материалы'));
const last = Math.max(0, ...inWork.map(p => allPeriods.indexOf(p)));
const wanted = readPublish(reg), worked = allPeriods.slice(0, last + 1);
const periods = PUBLISH ? allPeriods.slice(0, wanted.length) : worked;
if (PUBLISH && (!wanted.length || wanted.some((p, i) => p !== periods[i]?.name))) errors.push(`publish.json: периоды «${wanted.join(', ')}» — нужны столбцы coverage.tsv подряд от современности`);
const terr = new Set(t.coverage.map(r => r['Территория']));
for (const u of unit.keys()) if (!t.base.some(b => b['Единица'] === u)) errors.push(`base.tsv: нет единицы ${u}`);
for (const b of t.base) if (!terr.has(b['Территория разбора'])) errors.push(`base.tsv, ${b['Единица']}: нет территории «${b['Территория разбора']}» в coverage.tsv`);
const oldest = Math.min(...periods.map(p => p.lo)), oldestWorked = Math.min(oldest, ...worked.map(p => p.lo));
for (const e of data.events) if (e.year != null && e.year <= oldestWorked) errors.push(`${e.id}: год ${e.year} раньше разбираемых периодов — это материал для очереди`);
const stop = (list, what = 'ошибок в реестрах') => { console.error(`СТОП: ${what} — ${list.length}. Карты не построены.\n` + list.map(e => '  - ' + e).join('\n')); process.exit(1); };
if (errors.length) stop([...new Set(errors)]);
const blocks = publishProblems(t, periods.map(p => p.name), oldest);
if (PUBLISH && blocks.length) stop(blocks, 'публиковать нельзя, причин');

const getShape = id => readShapes([reg, pkg], [id])[0].geojson;
const parts = await buildHistory({ ne: neText, data, periods: periods.map(p => [p.hi, p.lo]), getShape, neUnit: u => unit.get(u), cacheDir });
const warnings = [];
for (const p of parts) { p.world.checkHolders(p.lo, p.hi); errors.push(...p.world.errors); warnings.push(...p.world.warnings); }
if (errors.length) stop([...new Set(errors)]);

// --- which maps ---------------------------------------------------------------------
const today = periods[0].hi, plan = [];   // { year, part, reasons, kind }
for (const [n, p] of parts.entries()) {
  const { years, decisions } = p.world.mapYears(p.lo, p.hi); p.decisions = decisions;
  for (const y of years) {
    const reasons = decisions.get(y)?.reasons || [], edge = y === p.lo && n === parts.length - 1;
    if (y === p.lo && !edge) continue;            // decided in the older period
    if (y === p.hi && n > 0 && !reasons.length) continue;
    plan.push({ year: y, part: p, reasons, kind: reasons.length ? 'по правилам' : edge ? 'край разобранного' : 'сегодня' });
  }
}
plan.sort((a, b) => a.year - b.year);
const open = parts.flatMap(p => [...p.decisions.values()].flatMap(d => d.near.filter(n => !n.by).map(n => `${n.event} (${d.year}): по контуру ${n.km2.toFixed(0)} км², площади из источника нет — нужна ли карта, решает владелец`)));
if (PUBLISH && open.length) stop(open, 'публиковать нельзя, причин');
for (const p of parts) for (const c of p.world.changes) { const km = p.world.parcelsOf(c.id).reduce((s, i) => s + p.parcels[i].km2, 0); if (c.srcKm2 && Math.abs(c.srcKm2 - km) > km * 0.1) warnings.push(`${c.id}: по контуру ${km.toFixed(0)} км², по источнику ${c.srcKm2} — проверь контур`); }
const years = plan.map(x => x.year);

// --- maps ---------------------------------------------------------------------------
const known = fs.existsSync(path.join(reg, 'colors.json')) ? JSON.parse(fs.readFileSync(path.join(reg, 'colors.json'), 'utf8')) : {};
fs.mkdirSync(path.join(out, 'borders'), { recursive: true }); fs.mkdirSync(path.join(out, 'coast'), { recursive: true });
const put = (f, text) => { const p = path.join(out, f), old = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; if (old !== text) fs.writeFileSync(p, text); return old == null ? 'новая' : old === text ? 'без изменений' : 'пересобрана'; };
const index = [], polMaps = [], names = {}, notes = {}, notesEn = {}, noEnglish = new Set(); let mapMs = 0, sizes = [];
const name = s => { if (s.ru) { if (names[s.name] && names[s.name] !== s.ru) warnings.push(`«${s.name}» переведено по-разному: ${names[s.name]} и ${s.ru}`); names[s.name] = s.ru; } return s.name; };
for (const p of parts) {
  const mine = plan.filter(x => x.part === p); if (!mine.length) continue;
  const topo = await simplify(p.topo, SIMPLIFY), land = `coast/land_hist_${p.hi}_${p.lo}.json`;
  put(land, JSON.stringify(await joinParcels(topo, () => 'land', () => ({}), 'land')));
  for (const m of mine) {
    const t1 = Date.now(), y = m.year, w = p.world, held = w.holdersAt(y), km = {};
    held.forEach((h, i) => { km[h] = (km[h] || 0) + p.parcels[i].km2; });
    const shown = held.map(h => h === 'none' ? null : w.shownAt(h, y));
    m.topo = await joinParcels(topo, i => shown[i], k => {
      if (RESERVED.includes(k)) return { NAME: null, SUBJECTO: null, PARTOF: null, BORDERPRECISION: 1, NOTE: null };
      const s = w.stateAt(k, y), pw = w.powerAt(k, y), ps = w.stateAt(pw, y);
      const note = s.note ? `hist:${k}:${s.row['С года']}` : null; if (note) { notes[note] = s.note; if (s.noteEn) notesEn[note] = s.noteEn; else noEnglish.add(`${k} ${s.row['С года']}`); }
      return { NAME: name(s), SUBJECTO: name(ps), PARTOF: null, BORDERPRECISION: 3, NOTE: note, ID: k, POWER: pw };
    });
    mapMs += Date.now() - t1;
    const geoms = obj(m.topo).geometries;
    const lost = new Set(shown.filter(k => k && !RESERVED.includes(k))); geoms.forEach(g => { if (g.type) lost.delete(g.properties.ID); });
    if (lost.size) warnings.push(`карта ${y}: после упрощения пропали ${[...lost].join(', ')}`);
    index.push({ year: y, file: `borders/world_${y}.json`, count: geoms.length, land, historical: true, ...(m.kind === 'сегодня' ? { draftNote: 'preliminary' } : {}) });
    for (const k of Object.keys(km).filter(k => !RESERVED.includes(k)).sort()) { const s = w.stateAt(k, y); polMaps.push({ ID: k, 'Карта': y, 'Название': s.name, 'Русское': s.ru, 'Контур': s.within ? 'с ' + s.within : 'свой', 'Самостоятельность': s.independent ? 'да' : 'нет', 'Верховная власть': w.powerAt(k, y), 'Площадь, км²': Math.round(km[k]) }); }
  }
}
// Colours: known ones stay, new powers get theirs from the neighbours on all these maps
const { colours, added, clashes } = pickColours(plan.map(m => m.topo), known);
for (const m of plan) {
  for (const g of obj(m.topo).geometries) if (g.properties.POWER) g.properties.COLOR = colours[g.properties.POWER];
  const text = JSON.stringify(m.topo); m.status = put(`borders/world_${m.year}.json`, text); sizes.push(text.length);
}
warnings.push(...clashes.map(([a, b]) => `соседи одного цвета: ${a} и ${b}`));
if (PUBLISH && added.length) warnings.push(`нет в colors.json, цвет подобран на ходу: ${added.join(', ')}`);
put('colors.json', JSON.stringify(colours, null, 1) + '\n');
index.sort((a, b) => a.year - b.year); polMaps.sort((a, b) => a['Карта'] - b['Карта'] || (a.ID < b.ID ? -1 : 1));
put('index-part.json', JSON.stringify(index, null, 1));
const siteIndex = site !== 'none' ? JSON.parse(fs.readFileSync(site, 'utf8')) : null;
if (siteIndex) put('index.json', JSON.stringify({ ...siteIndex, historicalTexts: TEXTS, years: mergeYears(siteIndex.years, index) }, null, 2));

// --- derived tables --------------------------------------------------------------------
const evMaps = [], onMap = new Map(), polEv = [], evName = Object.fromEntries(t.events.map(e => [e.ID, e['Название']]));
const firstShown = createFinder(parts), nearList = [], partOf = y => parts.find(p => y > p.lo && y <= p.hi);
for (const e of data.events) {
  const cs = parts.flatMap(p => p.world.changes.filter(c => c.event === e.id).map(c => ({ c, p }))), ss = data.states.filter(s => s.event === e.id);
  for (const y of new Set([...cs.map(x => x.c.year), ...ss.map(s => s.from)])) {
    const p = partOf(y); if (!p) continue;
    const d = p.decisions.get(y), km = d.byEvent.get(e.id) || 0;
    const shown = [...await Promise.all(cs.filter(x => x.c.year === y).map(x => firstShown(x.c, x.p, years))), ...ss.filter(s => s.from === y).map(s => p.world.firstShownState(s, years))];
    const first = shown.filter(x => x.map != null).map(x => x.map), mine = d.reasons.filter(r => r.event === e.id || ss.some(s => s.polity === r.polity) || cs.some(x => [x.c.from, x.c.to].includes(r.polity)));
    if (first.length) {                          // changes of one year first show on one and the same map
      const m = Math.min(...first), list = onMap.get(m) || onMap.set(m, new Map()).get(m);
      list.set(e, [...(list.get(e) || []), y].sort((a, b) => a - b));
    }
    evMaps.push({ 'Событие': e.id, 'Название': evName[e.id], 'Год': y, 'Сменилась верховная власть, км²': Math.round(km), 'Нужна карта': mine.length ? 'да' : 'нет', 'Почему': mine.map(r => r.kind + (r.polity ? ` (${r.polity})` : '')).join('; ') || (d.near.some(n => n.event === e.id) ? 'у порога: см. отчёт' : km ? `меньше ${THRESHOLD} км²` : 'верховная власть не сменилась'), 'Первая карта': first.length ? Math.min(...first) : '', 'Почему не видно': first.length ? '' : shown.map(x => x.why).join('; ') });
    for (const n of d.near.filter(n => n.event === e.id)) nearList.push(`${e.id} (${y}): по контуру ${n.km2.toFixed(0)} км², ${n.by === 'источник' ? `по источнику ${n.src}: карта ${n.need ? 'нужна' : 'не нужна'}` : n.by ? `решил владелец: карта ${n.need ? 'нужна' : 'не нужна'}` : '**нужно твоё решение**'}`);
  }
  for (const { c } of cs) for (const [k, r] of [[c.from, 'отдало'], [c.to, 'получило']]) if (!RESERVED.includes(k)) polEv.push({ ID: k, 'Год': c.year, 'Событие': e.id, 'Название': evName[e.id], 'Что': r, 'Другая сторона': r === 'отдало' ? c.to : c.from });
  for (const s of ss) polEv.push({ ID: s.polity, 'Год': s.from, 'Событие': e.id, 'Название': evName[e.id], 'Что': s.end ? 'прекратилось' : 'новое состояние' });
}
const table = (f, rows) => writeTsv(path.join(out, f), Object.keys(rows[0] || { '—': '' }), rows);
table('event-maps.tsv', evMaps); table('polity-maps.tsv', polMaps); table('polity-events.tsv', polEv.sort((a, b) => a.ID < b.ID ? -1 : a.ID > b.ID ? 1 : a['Год'] - b['Год']));

// --- texts of the page: names, cards, events of each map -------------------------------
const eventsIn = (name, text) => Object.fromEntries([...onMap].sort(([a], [b]) => a - b).map(([m, list]) => [m,
  [...list].sort(([, a], [, b]) => a[0] - b[0]).map(([e, ys]) => ({ years: ys, name: e.row[name] || e.row['Название'], text: e.row[text] || '' }))]));
put(TEXTS.ru, JSON.stringify({ names, notes, events: eventsIn('Название', 'Описание') }, null, 1));
put(TEXTS.en, JSON.stringify({ names: {}, notes: notesEn, events: eventsIn('Название (англ.)', 'Описание (англ.)') }, null, 1));
const noText = [...new Set([...onMap.values()].flatMap(l => [...l.keys()]))].filter(e => missingTexts(e.row).length).map(e => `${e.id}: событие есть на карте, не заполнено — ${missingTexts(e.row).join(', ')}`);
if (PUBLISH && noText.length) stop(noText, 'публиковать нельзя, причин');
blocks.push(...noText);
if (noEnglish.size) warnings.push(`карточки без английского текста: ${noEnglish.size} (${[...noEnglish].slice(0, 5).join(', ')}${noEnglish.size > 5 ? ' …' : ''})`);

// --- report -----------------------------------------------------------------------------
const marks = {}; for (const f of ['base', 'states', 'events', 'changes', 'fixes']) for (const r of t[f]) if (r['Отметка']) (marks[r['Отметка']] ||= []).push(`${f} ${r.ID || r['Единица']}`);
const siteYears = (siteIndex?.years || []).filter(e => !e.historical).map(e => e.year);
const drop = siteYears.filter(y => y >= oldest && y <= today && !years.includes(y));
const L = (h, a) => a.length ? [`\n## ${h}\n`, ...a.map(x => '- ' + x)] : [];
const covLeft = p => t.coverage.filter(r => !done.includes(r[p.name])).length;
const rep = ['# Отчёт сборки исторических карт', '', PUBLISH ? '**Для сайта.** Записи «ждёт подтверждения» на карты не действуют.' : '**Предпросмотр, не для сайта.** Показано всё, включая несогласованное и ждущее подтверждения.', '',
  `Периоды: ${periods.map(p => p.name).join(', ')}. Пакет: ${pkg ? Object.entries(touched).map(([f, k]) => `${f} — ${k.length}`).join(', ') : 'нет'}.`, '',
  '| Карта | Основание | Причина | Состояние |', '|---|---|---|---|',
  ...plan.map(m => `| ${m.year} | ${m.kind} | ${m.reasons.map(r => r.kind + (r.polity ? `: ${r.polity}` : `: ${r.event}, ${Math.round(r.km2)} км²`)).join('; ') || '—'} | ${m.status} |`),
  ...L('Уйдут с сайта (годы исходника без оснований)', drop.map(String)),
  ...L('Не согласовано: нужно твоё решение', marks['не согласовано'] || []),
  ...L('У порога, 950–1050 км²', nearList),
  ...(PUBLISH ? [] : L('Не пускает на сайт', blocks)),
  ...L('Ждут подтверждения', t.events.filter(e => e['Отметка'] === 'ждёт подтверждения').map(e => `${e.ID} ${e['Название']} — проверить после ${e['Проверить после'] || '?'}`)),
  ...L('Предупреждения', [...new Set(warnings)]),
  ...L('Новые цвета', added.length > 12 ? [`${added.length} держав`] : added.map(p => `${p}: ${colours[p]}`)),
  ...L('Ещё не разобрано', periods.map(p => `${p.name}: ${covLeft(p)} из ${t.coverage.length} территорий`)),
  ...L('Отметки', Object.entries(marks).filter(([k]) => !['не согласовано', 'ждёт подтверждения'].includes(k)).map(([k, v]) => `${k}: ${v.length}`)),
  ...L('Замеры', [...parts.map(p => `${p.stats.period}: изменений ${p.stats.changes}, участков ${p.stats.parcels}, вершин ${p.stats.vertices}, нарезка ${(p.stats.cutMs / 1000).toFixed(1)} с${p.stats.reused ? ' (из кэша)' : ''}, память ${p.stats.memMB} МБ`), `одна карта: ${(mapMs / plan.length / 1000).toFixed(2)} с, ${Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length / 1024)} КБ; вся сборка ${((Date.now() - T0) / 1000).toFixed(1)} с`])];
fs.writeFileSync(path.join(out, 'report.md'), rep.join('\n') + '\n');
const ov = parts[0].overlaps.filter(([, k]) => k > 0.5); if (ov.length) fs.writeFileSync(path.join(out, 'ne-overlaps.txt'), ov.map(([k, v]) => `${k}: ${v.toFixed(1)}`).join('\n'));
console.log(rep.join('\n'));
