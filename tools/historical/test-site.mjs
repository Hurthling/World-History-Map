// End-to-end test on temporary copies: package → preview → approval by name → registers → site.
//   node tools/historical/test-site.mjs            (about 30 s; the project itself is not touched)
// The real registers are copied, then a made-up "checked" state of them is published.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, REG } from './paths.mjs';
import { loadTables, readTsv, writeTsv, COLUMNS } from './tables.mjs';
import { buildPublished, mergeYears, publishedFrom } from './site.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-')), reg = path.join(tmp, 'reg'), pkg = path.join(tmp, 'pkg'), out = path.join(tmp, 'out'), dataDir = path.join(tmp, 'data');
let ok = 0, fail = 0;
const t = (name, cond, more = '') => { if (cond) { ok++; console.log('  ок   ' + name); } else { fail++; console.log(`  ОШИБКА ${name}\n${more}`); } };
const run = (tool, ...a) => { const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'historical', tool), ...a], { encoding: 'utf8' }); return { code: r.status, text: r.stdout + r.stderr }; };
const apply = (...a) => run('apply-package.mjs', '--reg', reg, '--out', out, ...a);
const snap = () => fs.readdirSync(reg, { recursive: true }).filter(f => fs.statSync(path.join(reg, f)).isFile()).sort().map(f => f + fs.readFileSync(path.join(reg, f), 'utf8')).join('\n');
const table = (dir, f, rows) => writeTsv(path.join(dir, f), COLUMNS[f] || Object.keys(rows[0]), rows);
const cell = (f, key, col) => loadTables(reg).t[f].find(r => (f === 'states' ? r.ID + ' ' + r['С года'] : r.ID ?? r['Территория']) === key)?.[col];
const publish = periods => fs.writeFileSync(path.join(reg, 'publish.json'), JSON.stringify({ periods }));

// The registers without anything real in them but the modern base
fs.cpSync(REG, reg, { recursive: true });
for (const f of ['events.tsv', 'changes.tsv', 'fixes.tsv']) table(reg, f, []);
publish([]);
const N = 'не согласовано', T = 'Южный Судан';
table(pkg, 'events.tsv', [{ ID: 'T1', 'Название': 'Проба', 'Описание': 'Пробное описание', 'Год': 2011, 'Источники': 'test', 'Отметка': N }]);
table(pkg, 'sources.tsv', [{ ID: 'test', 'Название': 'Проба' }]);
table(pkg, 'changes.tsv', [{ ID: 'TC1', 'Событие': 'T1', 'От кого': 'sudan', 'Кому': 'south-sudan', 'Контур': 'NE:SDS', 'Отметка': N }]);
table(pkg, 'states.tsv', [{ ID: 'south-sudan', 'С года': 2011, 'Название': 'South Sudan', 'Русское': T, 'Тип': 'государство', 'Самостоятельность': 'да', 'Карточка': 'Пробный текст', 'Карточка (англ.)': 'Test text', 'Событие': 'T1' }, { ID: 'south-sudan', 'С года': '?', 'Отметка': 'удалить' }]);
table(pkg, 'coverage.tsv', [{ 'Территория': T, 'Современность': 'проверено' }]);   // without the period columns
const setCov = (dir, v) => table(dir, 'coverage.tsv', readTsv(path.join(dir, 'coverage.tsv')).map(r => ({ ...r, ...v })));
table(reg, 'coverage.tsv', readTsv(path.join(reg, 'coverage.tsv')).map(r => r['Территория'] === T ? { ...r, '2026–2010': 'в работе' } : r));

console.log('Перенос пакета');
let was = snap(), r = apply('--pkg', pkg);
t('без --write ничего не записано', r.code === 0 && snap() === was && r.text.includes('Ничего не записано'), r.text);
r = apply('--pkg', pkg, '--approve', 'T1, T9', '--write');
t('одобрение несуществующей записи → стоп, реестры прежние', r.code === 1 && snap() === was && r.text.includes('T9'), r.text);
fs.writeFileSync(path.join(pkg, 'лишний.txt'), ''); r = apply('--pkg', pkg, '--write'); fs.rmSync(path.join(pkg, 'лишний.txt'));
t('посторонний файл в пакете → стоп', r.code === 1 && snap() === was, r.text);
const good = fs.readFileSync(path.join(pkg, 'changes.tsv'), 'utf8'); fs.writeFileSync(path.join(pkg, 'changes.tsv'), good.replace('sudan\tsouth-sudan', 'egypt\tnowhere'));
r = apply('--pkg', pkg, '--write'); fs.writeFileSync(path.join(pkg, 'changes.tsv'), good);
t('ошибка в пакете → стоп, реестры прежние', r.code === 1 && snap() === was, r.text);
r = apply('--pkg', pkg, '--approve', 'T1', '--write');
t('перенос с одобрением одного события', r.code === 0 && r.text.includes('Записано'), r.text);
t('  отметка снята только с него', cell('events', 'T1', 'Отметка') === '' && cell('changes', 'TC1', 'Отметка') === N);
t('  состояние заменено, прежнее удалено', cell('states', 'south-sudan 2011', 'Русское') === T && cell('states', 'south-sudan ?', 'ID') === undefined);
t('  полнота: новый столбец записан, прежний период не стёрт', cell('coverage', T, 'Современность') === 'проверено' && cell('coverage', T, '2026–2010') === 'в работе');
r = apply('--approve', 'TC1', '--write');
t('одобрение позже, без пакета', r.code === 0 && cell('changes', 'TC1', 'Отметка') === '', r.text);

console.log('Публикация');
fs.mkdirSync(path.join(dataDir, 'borders'), { recursive: true });
const old = [1994, 2000, 2010].map(year => ({ year, file: `borders/world_${year}.json` })); for (const e of old) fs.writeFileSync(path.join(dataDir, e.file), 'исходник');
const stops = () => { try { buildPublished(dataDir, old, reg); return false; } catch { return true; } };
t('publish.json пуст → сайт без исторических карт', publishedFrom(reg) === null);
publish(['2026–2010']);
t('основа не проверена → публикация остановлена, карты прежние', stops() && fs.readdirSync(path.join(dataDir, 'borders')).length === 3);
for (const f of ['base.tsv', 'states.tsv']) table(reg, f, readTsv(path.join(reg, f)).map(x => ({ ...x, 'Отметка': '' })));
setCov(reg, { 'Современность': 'проверено', '2026–2010': 'изменений нет', '2010–2000': 'в работе' });
// the older period is still in work: its unfinished rows must not stop the published one
table(reg, 'events.tsv', [...readTsv(path.join(reg, 'events.tsv')), { ID: 'T2', 'Название': 'Ранняя', 'Год': 2005, 'Источники': 'test', 'Отметка': N }]);
publish(['2010–2000']); t('период не подряд от современности → стоп', stops());
publish(['2026–2010']);
t('событие карты без английского текста → стоп', stops());
table(reg, 'events.tsv', readTsv(path.join(reg, 'events.tsv')).map(e => e.ID === 'T1' ? { ...e, 'Название (англ.)': 'Test', 'Описание (англ.)': 'Test description' } : e));
let part = null; try { part = buildPublished(dataDir, old, reg); } catch (e) { console.log(e.message); }
t('проверено → карты 2010, 2011 и 2026', JSON.stringify(part?.map(e => e.year)) === '[2010,2011,2026]');
const rows = mergeYears(old, part || []);
t('  годы сайта: исходник до 2010, дальше наши', JSON.stringify(rows.map(e => [e.year, Boolean(e.historical)])) === '[[1994,false],[2000,false],[2010,true],[2011,true],[2026,true]]');
t('  «предварительная» только у карты «сегодня»', JSON.stringify(rows.filter(e => e.draftNote).map(e => e.year)) === '[2026]');
t('  все файлы на месте, 2010 — уже не исходник', rows.every(e => fs.existsSync(path.join(dataDir, e.file)) && (!e.land || fs.existsSync(path.join(dataDir, e.land)))) && fs.readFileSync(path.join(dataDir, 'borders/world_2010.json'), 'utf8') !== 'исходник');
const map = y => JSON.parse(fs.readFileSync(path.join(dataDir, `borders/world_${y}.json`), 'utf8')).objects.borders.geometries.map(g => g.properties), ss = map(2011).find(p => p.ID === 'south-sudan');
t('  Южный Судан есть в 2011 и нет в 2010', Boolean(ss) && !map(2010).some(p => p.ID === 'south-sudan'));
t('  текст карточки и русское название дошли', (x => x.notes[ss.NOTE] === 'Пробный текст' && x.names['South Sudan'] === T)(JSON.parse(fs.readFileSync(path.join(dataDir, 'historical-ru.json'), 'utf8'))));
const texts = l => JSON.parse(fs.readFileSync(path.join(dataDir, `historical-${l}.json`), 'utf8'));
t('  английский текст карточки дошёл', texts('en').notes[ss.NOTE] === 'Test text');
t('  событие — на карте 2011 и только на ней, на двух языках', JSON.stringify([texts('ru').events, texts('en').events]) === JSON.stringify([{ 2011: [{ years: [2011], name: 'Проба', text: 'Пробное описание' }] }, { 2011: [{ years: [2011], name: 'Test', text: 'Test description' }] }]), JSON.stringify(texts('ru').events));
table(reg, 'changes.tsv', readTsv(path.join(reg, 'changes.tsv')).map(x => ({ ...x, 'Отметка': N })));
t('несогласованная запись периода → стоп', stops());
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nИтого: ${ok} прошло, ${fail} не прошло`); process.exit(fail ? 1 : 0);
