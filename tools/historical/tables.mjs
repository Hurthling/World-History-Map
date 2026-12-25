// =============================================================================
// tables.mjs — reads the registers (TSV, UTF-8, open in Excel) and turns the Russian
// columns into engine fields. A package folder (same files, only new or changed rows)
// is laid over the registers: a row with the same key replaces the old one.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';

export const COLUMNS = {
  'base.tsv': ['Единица', 'Название NE', 'Образование', 'Территория разбора', 'Отметка', 'Примечание'],
  'polities.tsv': ['ID', 'Название', 'Предшественники', 'Преемники', 'Источники', 'Примечание'],
  'states.tsv': ['ID', 'С года', 'Название', 'Русское', 'Тип', 'Самостоятельность', 'Верховная власть', 'Отношения', 'Сюзерен', 'Показ', 'Карточка', 'Карточка (англ.)', 'Событие', 'Источники', 'Отметка', 'Примечание'],
  'events.tsv': ['ID', 'Название', 'Название (англ.)', 'Год', 'Дата', 'Точность', 'Подтверждено', 'Проверить после', 'Основание', 'Источники', 'Отметка', 'Описание', 'Описание (англ.)', 'Карта по решению'],
  'changes.tsv': ['ID', 'Событие', 'Год', 'Порядок', 'От кого', 'Кому', 'Контур', 'Площадь по источнику', 'Источники', 'Отметка', 'Примечание'],
  'fixes.tsv': ['ID', 'От кого', 'Кому', 'Контур', 'Причина', 'Источники', 'Отметка'],
  'sources.tsv': ['ID', 'Автор', 'Название', 'Год', 'Вид', 'Ссылка', 'Дата обращения', 'Файл', 'Примечание'],
  'coverage.tsv': null, // «Территория», «Современность», then one column per period
};
const KEYS = { 'base.tsv': r => r['Единица'], 'states.tsv': r => r.ID + ' ' + r['С года'], 'coverage.tsv': r => r['Территория'] };
export const keyOf = (file, row) => (KEYS[file] || (r => r.ID))(row);
export const MARKS = ['', 'на проверку', 'не согласовано', 'ждёт подтверждения', 'удалить']; // «удалить» — only in a package: the row leaves the registers

export function readTsv(file) {
  if (!fs.existsSync(file)) return [];
  const lines = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  const head = lines[0].split('\t');
  return lines.slice(1).map((l, i) => {
    const cells = l.split('\t');
    if (cells.length > head.length) throw new Error(`${path.basename(file)}, строка ${i + 2}: ячеек больше, чем столбцов`);
    return Object.fromEntries(head.map((h, k) => [h, (cells[k] ?? '').trim()]));
  });
}
export function writeTsv(file, cols, rows) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '\uFEFF' + [cols, ...rows.map(r => cols.map(c => String(r[c] ?? '').replace(/[\t\r\n]+/g, ' ')))].map(r => r.join('\t')).join('\n') + '\n');
}
export function loadTables(dir, pkg) {
  const out = {}, touched = {}, errors = [];
  for (const f of Object.keys(COLUMNS)) {
    const key = KEYS[f] || (r => r.ID), rows = new Map();
    for (const [d, isPkg] of [[dir, false], [pkg, true]]) {
      if (!d) continue;
      const seen = new Set();
      for (const r of readTsv(path.join(d, f))) {
        for (const c of COLUMNS[f] || []) if (!(c in r)) errors.push(`${f}: нет столбца «${c}»`);
        const k = key(r);
        if (seen.has(k)) errors.push(`${f}: ключ «${k}» повторяется`);
        seen.add(k);
        if (!MARKS.includes(r['Отметка'] || '')) errors.push(`${f}, ${k}: неизвестная отметка «${r['Отметка']}»`);
        if (r['Отметка'] === 'удалить') { if (!isPkg || !rows.delete(k)) errors.push(`${f}, ${k}: «удалить» — только в пакете и только для существующей строки`); } else rows.set(k, { ...rows.get(k), ...r }); // a package may lack a column of coverage.tsv: its old value stays
        if (isPkg) (touched[f] ||= []).push(k);
      }
    }
    out[f.replace('.tsv', '')] = [...rows.values()];
  }
  return { t: out, touched, errors: [...new Set(errors)] };
}

const year = s => s === '' ? null : s === '?' ? -Infinity : Number(s);
const list = s => (s || '').split(/[;,]/).map(x => x.trim()).filter(Boolean);
// publish: rows waiting for confirmation stay in the registers but do not act on the maps
export function toEngine(t, unitsOf, { publish = false } = {}) {
  const WAIT = 'ждёт подтверждения', waits = new Set(t.events.filter(e => e['Отметка'] === WAIT).map(e => e.ID));
  const pending = r => r['Отметка'] === WAIT || waits.has(r['Событие']);
  const errors = [];
  const ids = new Set(t.polities.map(p => p.ID)), src = new Set(t.sources.map(s => s.ID)), evIds = new Map(t.events.map(e => [e.ID, e]));
  const known = (p, where) => { if (!ids.has(p) && !['none', 'unknown', 'todo'].includes(p)) errors.push(`${where}: нет образования «${p}» в polities.tsv`); };
  const checkSrc = (r, where, inherited = []) => {
    const own = list(r['Источники']);
    for (const s of own) if (!src.has(s)) errors.push(`${where}: нет источника «${s}»`);
    if (!own.length && !inherited.length && r['Отметка'] !== 'на проверку') errors.push(`${where}: нет источника и нет отметки «на проверку»`);
  };
  const num = (s, where) => { const y = year(s); if (y !== null && Number.isNaN(y)) errors.push(`${where}: год «${s}» — не число`); return y; };
  const evSrc = id => list(evIds.get(id)?.['Источники']);
  for (const e of t.events) checkSrc(e, `events ${e.ID}`);
  for (const p of t.polities) for (const c of ['Предшественники', 'Преемники']) list(p[c]).forEach(x => known(x, `polities ${p.ID}`));
  const states = t.states.map(s => {
    const w = `states ${s.ID} ${s['С года']}`; known(s.ID, w); if (s['Верховная власть']) known(s['Верховная власть'], w);
    if (s['Событие'] && !evIds.has(s['Событие'])) errors.push(`${w}: нет события ${s['Событие']}`);
    if (s['С года'] !== '?' ) checkSrc(s, w, evSrc(s['Событие']));
    return { polity: s.ID, from: num(s['С года'], w), end: s['Тип'] === 'конец', type: s['Тип'], independent: s['Самостоятельность'] === 'да',
      power: s['Верховная власть'] || s.ID, relation: s['Отношения'], hidden: s['Показ'] === 'нет', within: s['Показ'].startsWith('с ') ? s['Показ'].slice(2).trim() : null,
      event: s['Событие'], pending: pending(s), name: s['Название'], ru: s['Русское'], note: s['Карточка'], noteEn: s['Карточка (англ.)'], row: s };
  });
  const events = t.events.map(e => ({ id: e.ID, year: num(e['Год'], `events ${e.ID}`), decision: e['Карта по решению'], row: e }));
  const shapeOf = (r, where) => {
    const s = r['Контур'];
    if (!s) { errors.push(`${where}: нет контура`); return { shape: '' }; }
    if (!s.startsWith('NE:')) return { shape: s };
    const units = new Set(s.slice(3).split('+').map(x => x.trim()));
    for (const u of units) if (!unitsOf.has(u)) errors.push(`${where}: нет единицы Natural Earth «${u}»`);
    return { shape: s, units };
  };
  const changes = t.changes.map(c => {
    const w = `changes ${c.ID}`; known(c['От кого'], w); known(c['Кому'], w); checkSrc(c, w, evSrc(c['Событие']));
    return { id: c.ID, event: c['Событие'], ...(c['Год'] ? { year: num(c['Год'], w) } : {}), order: Number(c['Порядок'] || 0), from: c['От кого'], to: c['Кому'], ...shapeOf(c, w), srcKm2: c['Площадь по источнику'] ? Number(c['Площадь по источнику']) : null, pending: pending(c), row: c };
  });
  const fixes = t.fixes.map(f => ({ id: f.ID, from: f['От кого'], to: f['Кому'], ...shapeOf(f, `fixes ${f.ID}`), row: f }));
  for (const b of t.base) known(b['Образование'], `base ${b['Единица']}`);
  for (const c of changes) if (c.pending && c.shape === 'всё') errors.push(`changes ${c.ID ?? c.id}: ждёт подтверждения — контур «всё» нельзя, назови участок`);
  const act = list => publish ? list.filter(x => !x.pending) : list;
  return { base: Object.fromEntries(t.base.map(b => [b['Единица'], b['Образование']])), states: act(states), events, changes: act(changes), fixes, errors };
}
// Texts an event still needs before it can stand in the list of the page (panel «О карте»): the name
// in both languages; the description may be empty, but not in one language only
export function missingTexts(e) {
  const out = ['Название', 'Название (англ.)'].filter(c => !e[c]);
  if (Boolean(e['Описание']) !== Boolean(e['Описание (англ.)'])) out.push(e['Описание'] ? 'Описание (англ.)' : 'Описание');
  return out;
}
// What keeps maps from the public site. periods: names of the coverage columns to be published;
// oldest: their early edge — events of older periods are not on these maps and do not stop them
export function publishProblems(t, periods, oldest = -Infinity) {
  const evYear = new Map(t.events.map(e => [e.ID, Number(e['Год'])]));
  const acts = (f, r) => f === 'events' ? !(evYear.get(r.ID) <= oldest) : f === 'changes' ? !(Number(r['Год'] || evYear.get(r['Событие'])) <= oldest) : true;
  const out = [], done = ['проверено', 'изменений нет'], n = (rows, what) => { if (rows.length) out.push(`${what}: ${rows.length} (${rows.slice(0, 5).join(', ')}${rows.length > 5 ? ' …' : ''})`); };
  for (const f of ['base', 'polities', 'states', 'events', 'changes', 'fixes']) n(t[f].filter(r => r['Отметка'] === 'не согласовано' && acts(f, r)).map(r => r.ID || r['Единица']), `не согласовано, ${f}`);
  n(t.base.filter(r => r['Отметка'] === 'на проверку').map(r => r['Единица']), 'современная основа на проверке');
  n(t.states.filter(r => r['С года'] === '?' && r['Отметка'] === 'на проверку').map(r => r.ID), 'современные состояния на проверке');
  for (const c of ['Современность', ...periods]) n(t.coverage.filter(r => !done.includes(r[c])).map(r => r['Территория']), `не разобрано, ${c}`);
  return out;
}
