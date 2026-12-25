// Tests of the engine and of the area formula: node test.mjs
import mapshaper from 'mapshaper';
import { createWorld } from './engine.mjs';
import { areaKm2 } from './area.mjs';
import { createFinder } from './shown.mjs';
import { toEngine, publishProblems, missingTexts } from './tables.mjs';
import { buildHistory } from './history.mjs';
let ok = 0, fail = 0;
const t = (name, got, want) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) { ok++; console.log('  ок   ' + name); } else { fail++; console.log(`  ОШИБКА ${name}\n         получено ${g}\n         ожидалось ${w}`); } };
const S = (polity, from, o = {}) => ({ polity, from, independent: true, power: polity, type: 'государство', ...o });
const BIG = -Infinity;
// world: parcels {name: [km2, holder today]}
// Events may be a year or [year, the owner's word for the threshold]
function world(land, states, events, changes) {
  const parcels = Object.entries(land).map(([id, [km2]]) => ({ id, km2, unit: id, shapes: new Set([id]) }));
  const base = Object.fromEntries(Object.entries(land).map(([k, v]) => [k, v[1]]));
  const ch = [];
  changes.forEach(([event, from, to, ids, o = {}], i) => ids.split(' ').forEach((s, k) => ch.push({ id: `C${i}${k || ''}`, event, from, to, shape: s, ...o })));
  return createWorld({ parcels, base, states, events: Object.entries(events).map(([id, v]) => ({ id, year: [v].flat()[0], decision: [v].flat()[1] })), changes: ch });
}
// The real finder of the first map (shown.mjs): parcels drawn as a row of squares
function shown(w, years) {
  const n = w.holdersAt(0).length, sq = i => [[i, 0], [i, 1], [i + 1, 1], [i + 1, 0], [i, 0]];
  const topo = { type: 'Topology', arcs: Array.from({ length: n }, (_, i) => sq(i)), objects: { p: { type: 'GeometryCollection', geometries: Array.from({ length: n }, (_, i) => ({ type: 'Polygon', arcs: [[i]] })) } } };
  const part = { topo, world: w, lo: -1e9, hi: 1e9 }, f = createFinder([part]);
  return Promise.all(w.changes.map(c => f(c, part, years)));
}
const AB = [S('A', BIG), S('B', BIG), S('V', BIG)];
const years = (w, a, b) => w.mapYears(a, b).years.filter(y => y > a && y < b);

console.log('Раздел 6 cases.md');
let w = world({ p1: [250, 'B'], p2: [250, 'B'], p3: [250, 'B'], p4: [250, 'B'], a: [9e3, 'A'], b: [9e3, 'B'] }, AB, { E: 2005 }, [['E', 'A', 'B', 'p1 p2 p3 p4', { srcKm2: 250 }]]);
t('одно событие, 4 × 250 = 1000 по источнику → карта', years(w, 2000, 2010), [2005]);
w = world({ p1: [300, 'B'], p2: [300, 'B'], p3: [300, 'B'], p4: [300, 'B'], a: [9e3, 'A'], b: [9e3, 'B'] }, AB, { E1: 2005, E2: 2005, E3: 2005, E4: 2005 }, [1, 2, 3, 4].map(i => ['E' + i, 'A', 'B', 'p' + i]));
t('4 независимых по 300 → карты нет', years(w, 2000, 2010), []);
w = world({ p1: [600, 'B'], p2: [600, 'B'], a: [9e3, 'A'], b: [9e3, 'B'] }, AB, { E: 2004 }, [['E', 'A', 'B', 'p1'], ['E', 'A', 'B', 'p2', { year: 2006 }]]);
t('одно событие, по 600 в разные годы → карты нет', years(w, 2000, 2010), []);
const X = { p: [400, 'B'], a: [9e3, 'A'], b: [9e3, 'B'] };
w = world(X, AB, { E: 2012 }, [['E', 'A', 'B', 'p']]);
t('400 км² в 2012, карты 2010 и 2015 → видно с 2015', (await shown(w, [2010, 2015]))[0].map, 2015);
t('добавили карту 2013 → видно с 2013', (await shown(w, [2010, 2013, 2015]))[0].map, 2013);
w = world({ ...X, p: [400, 'A'] }, AB, { E: 2012, R: 2014 }, [['E', 'A', 'B', 'p'], ['R', 'B', 'A', 'p']]);
t('возврат в 2014, карты 2010 и 2015 → обе только в реестре', (await shown(w, [2010, 2015])).map(x => x.map), [null, null]);
t('  на карте 2015 участок у А', w.holderAt(0, 2015), 'A');
t('  добавили карту 2013 → передача видна в 2013, возврат в 2015', (await shown(w, [2010, 2013, 2015])).map(x => x.map), [2013, 2015]);
t('  добавили карту 2013 → на ней участок у Б', [w.holderAt(0, 2010), w.holderAt(0, 2013), w.holderAt(0, 2015)], ['A', 'B', 'A']);
w = world({ p: [1500, 'A'], a: [9e3, 'A'], b: [9e3, 'B'] }, AB, { E: 2005, R: 2005 }, [['E', 'A', 'B', 'p', { order: 1 }], ['R', 'B', 'A', 'p', { order: 2 }]]);
t('1500 км² с возвратом в том же году → карты нет', years(w, 2000, 2010), []);
w = world({ s: [40, 's'], b: [9e3, 'B'] }, [...AB, S('s', BIG), S('s', 2003, { independent: false, power: 'B', event: 'E' }), S('s', 2007, { event: 'R' })], { E: 2003, R: 2007 }, []);
t('государство 40 км² утратило и вернуло самостоятельность → 2 карты', years(w, 2000, 2010), [2003, 2007]);
const feud = (km) => world({ f: [km, 'f'], b: [9e3, 'B'] }, [...AB, S('f', 1200, { type: 'феодальное владение', independent: false, power: 'B' })], { E: 1200 }, [['E', 'B', 'f', 'f']]);
t('феодальное владение 800 км² → карты нет', years(feud(800), 1190, 1210), []);
w = world({ f: [1200, 'f'], b: [9e3, 'B'], a: [9e3, 'A'] }, [...AB, S('f', 1200, { type: 'феодальное владение', independent: false, power: 'B' })], { E: 1200 }, [['E', 'A', 'f', 'f']]);
t('феодальное владение 1200 км² со сменой верховной власти → карта', years(w, 1190, 1210), [1200]);
const FF = [...AB, S('f', BIG, { type: 'феодальное владение', independent: false, power: 'B' }), S('g', BIG, { type: 'феодальное владение', independent: false, power: 'B' })];
w = world({ f: [2e3, 'f'], g: [2e3, 'g'], p: [1500, 'g'] }, FF, { E: 1200 }, [['E', 'f', 'g', 'p']]);
t('граница между владениями одной власти, 1500 км² → карты нет', years(w, 1190, 1210), []);
t('  но показана на следующей карте', (await shown(w, [1190, 1210]))[0].map, 1210);
const small = [...AB, S('small', BIG, { independent: false, power: 'B', type: 'общий контур' }), S('f', BIG, { type: 'феодальное владение', independent: false, power: 'B', within: 'small' }), S('g', BIG, { type: 'феодальное владение', independent: false, power: 'B', within: 'small' })];
w = world({ f: [2e3, 'f'], g: [2e3, 'g'], p: [1500, 'g'] }, small, { E: 1200 }, [['E', 'f', 'g', 'p']]);
t('то же внутри общего контура → только реестр', (await shown(w, [1190, 1210]))[0], { map: null, why: 'внутри общего контура' });
w = world({ p: [2000, 'B'], a: [9e3, 'A'] }, AB, { E: 2001 }, [['E', 'A', 'B', 'p', { year: 2003 }]]);
t('бои кончились в 2001, управление передали в 2003 → карта 2003', years(w, 2000, 2010), [2003]);

console.log('Случаи из ответа Codex и cases.md');
w = world({ s: [21e3, 'baroda'], g: [9e5, 'GB'] }, [S('GB', BIG), S('baroda', BIG), S('baroda', 1875, { independent: false, power: 'GB', event: 'E' }), S('baroda', 1881, { event: 'R' })], { E: 1875, R: 1881 }, []);
t('Барода: карты 1875 и 1881 без перехода земли', years(w, 1870, 1890), [1875, 1881]);
t('  власть 1874, 1878, 1881', [1874, 1878, 1881].map(y => w.powerAt('baroda', y)), ['baroda', 'GB', 'baroda']);
t('  площадь смены власти учтена', Math.round(w.decide(1875).byEvent.get('E')), 21000);
w = world({ p: [5e3, 'V'], a: [9e3, 'A'], b: [9e3, 'B'], v: [9e3, 'V'] }, AB, { E1: 1950, E2: 1970 }, [['E1', 'A', 'B', 'p'], ['E2', 'B', 'V', 'p']]);
t('А → Б → В', [1940, 1960, 1980].map(y => w.holderAt(0, y)), ['A', 'B', 'V']);
w = world({ p: [5e3, 'V'], a: [9e3, 'A'], v: [9e3, 'V'] }, AB, { E1: 1950 }, [['E1', 'A', 'B', 'p']]);
t('пропущен переход Б → В → ошибка', w.errors.length, 1);
w = world({ p: [300, 'V'], a: [9e3, 'A'], b: [9e3, 'B'] }, AB, { E1: 1950, E2: 1950 }, [['E1', 'A', 'B', 'p'], ['E2', 'B', 'V', 'p']]);
t('две передачи участка в один год без порядка → ошибка', w.errors.some(e => e.includes('порядок')), true);
w = world({ k: [6e4, 'KR'], n: [2e3, 'KR'], kp: [12e4, 'KP'] }, [S('KR', BIG), S('KP', BIG), S('UN', BIG)], { E: 1953 }, [['E', 'KP', 'UN', 'n'], ['E', 'UN', 'KR', 'n', { year: 1954 }]]);
t('Корея: 1953 и 1954 — годы одного события раздельно', years(w, 1950, 1960), [1953, 1954]);
const Z = ['SU', 'US', 'GB', 'FR'];
w = world(Object.fromEntries(Z.map(z => ['z' + z, [8e4, 'DE']])), [...Z.map(z => S(z, BIG)), S('DE', BIG), S('DE', 1945, { end: true, event: 'E' }), S('DE', 1990, {}), ...Z.flatMap(z => [S('zone' + z, 1945, { independent: false, power: z, type: 'оккупационная зона' }), S('zone' + z, 1990, { end: true })])], { E: 1945, R: 1990 }, [...Z.map(z => ['E', 'DE', 'zone' + z, 'z' + z]), ...Z.map(z => ['R', 'zone' + z, 'DE', 'z' + z])]);
t('зоны Германии (упрощённо): 1945 — цвет держав, свои контуры', Z.map((z, i) => [w.holderAt(i, 1945), w.powerAt('zone' + z, 1945)]), Z.map(z => ['zone' + z, z]));
t('  ошибок нет', w.errors, []);
w = world({ e: [45e3, 'EE'], s: [2e7, 'SU'] }, [S('SU', BIG), S('EE', BIG), S('EE', 1940, { independent: false, power: 'SU', event: 'E' }), S('EE', 1991, { event: 'R' })], { E: 1940, R: 1991 }, []);
t('Эстония: карты 1940 и 1991, контур свой всё время', [years(w, 1935, 1995), w.shownAt('EE', 1960)], [[1940, 1991], 'EE']);
w = world({ y: [24e4, 'YU'] }, [S('YU', BIG), S('NDH', 1941, { hidden: true, event: 'E' }), S('NDH', 1945, { end: true, event: 'R' })], { E: 1941, R: 1945 }, []);
t('Хорватия 1941–1945: в реестре есть, карт нет', years(w, 1935, 1950), []);
w = world({ s: [78e3, 'SC'], e: [15e4, 'EN'] }, [S('EN', BIG), S('SC', BIG), S('SC', 1603, { power: 'EN', relation: 'личная уния', event: 'E' })], { E: 1603 }, []);
t('Шотландия 1603: уния, самостоятельность сохранена, карта по площади', [w.errors, w.decide(1603).reasons.map(r => r.kind)], [[], ['площадь']]);
w = world({ p: [5e3, 'A'], a: [9e3, 'A'] }, AB, { E: 1700 }, [['E', 'unknown', 'A', 'p']]);
t('«неизвестно» → А: карты не требует', years(w, 1690, 1710), []);
w = world({ p: [5e3, 'A'] }, [S('A', 1700)], { E: 1700 }, [['E', 'none', 'A', 'p']]);
t('на пустом месте появилось государство → карта', years(w, 1690, 1710), [1700]);
w = world({ p: [5e3, 'A'], b: [9e3, 'B'] }, [S('A', 1700), S('B', BIG), S('B', 1650, { end: true })], {}, []); w.checkHolders(1600, 1800);
t('земля у того, кого уже нет → ошибка', w.errors.length > 0, true);

console.log('Порог 950–1050 км² (решение владельца 24.12.2026)');
const edge = (km, src, word) => { const x = world({ p: [km, 'B'], a: [9e3, 'A'], b: [9e3, 'B'] }, AB, { E: [2005, word] }, [['E', 'A', 'B', 'p', src ? { srcKm2: src } : {}]]).decide(2005); return [x.reasons.length > 0, x.near.map(n => n.by)]; };
t('990 по контуру, 1012 по источнику → карта', edge(990, 1012), [true, ['источник']]);
t('1010 по контуру, 985 по источнику → карты нет', edge(1010, 985), [false, ['источник']]);
t('990 без источника, владелец сказал «да» → карта', edge(990, null, 'да'), [true, ['владелец']]);
t('1010 без источника и решения → вопрос владельцу', edge(1010), [true, [null]]);
t('940 и 1060 → решает контур', [edge(940, 1100), edge(1060, 900)], [[false, []], [true, []]]);

console.log('Замечания Codex от 24.12.2026');
w = world({ p1: [600, 'v'], p2: [600, 'B'], a: [9e3, 'A'], b: [9e3, 'B'] }, [...AB, S('v', BIG, { type: 'владение', independent: false, power: 'B' })], { E1: 2005, E2: 2005 }, [['E1', 'A', 'B', 'p1 p2', { order: 1 }], ['E2', 'B', 'v', 'p1', { order: 2 }]]);
t('А → Б 1200 км², затем 600 км² своему владению → 1200 и 0, карта', [w.decide(2005).byEvent.get('E1'), w.decide(2005).byEvent.get('E2') || 0, years(w, 2000, 2010)], [1200, 0, [2005]]);
w = world({ p: [1200, 'v'], b: [9e3, 'B'] }, [S('B', BIG), S('A', BIG), S('A', 2005, { independent: false, power: 'B', event: 'S' }), S('v', BIG, { type: 'владение', independent: false, power: 'B' })], { S: 2005, T: 2005 }, [['T', 'A', 'v', 'p']]);
t('А подчинилось Б, потом его землю передали владению Б → площадь за подчинением', [...w.decide(2005).byEvent], [['S', 1200]]);
w = world({ p: [1200, 'V'], a: [9e3, 'A'], b: [9e3, 'B'] }, AB, { E1: 2005, E2: 2005 }, [['E1', 'A', 'B', 'p', { order: 1 }], ['E2', 'B', 'V', 'p', { order: 2 }]]);
t('А → Б → В в одном году, власти разные → площадь за последним', [...w.decide(2005).byEvent], [['E2', 1200]]);

const box = (x0, x1) => ({ type: 'Polygon', coordinates: [[[x0, 0], [x0, 1], [x1, 1], [x1, 0], [x0, 0]]] });
const neF = [['SDN', 0, 2], ['SDS', 2, 3], ['EGY', 3, 5]].map(([u, a, b]) => ({ type: 'Feature', properties: { GU_A3: u }, geometry: box(a, b) }));
const mini = (periods, more = {}) => buildHistory({ ne: JSON.stringify({ type: 'FeatureCollection', features: neF }), periods, getShape: more.getShape, neUnit: u => neF.find(f => f.properties.GU_A3 === u),
  data: { base: { SDN: 'sudan', SDS: more.today || 'south', EGY: 'egypt' }, states: [S('sudan', BIG), S('egypt', BIG), S('south', 2011, { event: 'E' })], fixes: [], events: [{ id: 'E', year: 2011 }], changes: [{ id: 'C', event: 'E', from: 'sudan', to: 'south', shape: 'NE:SDS', units: new Set(['SDS']), pending: more.pending }] } });
for (const periods of [[[2026, 2010]], [[2026, 2020], [2020, 2010]], [[2026, 2018], [2018, 2014], [2014, 2010]]]) {
  const r = await mini(periods), l = r[r.length - 1], km = y => { const o = {}; l.world.holdersAt(y).forEach((h, i) => { o[h] = Math.round((o[h] || 0) + l.parcels[i].km2); }); return o; };
  t(`контур NE:SDS, периодов ${periods.length} → 2010 и 2011 годы`, [r.flatMap(p => p.world.errors), Object.keys(km(2010)).sort(), Object.keys(km(2011)).sort(), l.world.decide(2011).reasons.length], [[], ['egypt', 'sudan'], ['egypt', 'south', 'sudan'], 2]);
}
for (const periods of [[[2026, 2010]], [[2026, 2020], [2020, 2010]]]) {
  const r = await mini(periods, { pending: true, today: 'sudan' }), l = r[r.length - 1];
  t(`предпросмотр ждущей передачи, периодов ${periods.length}: основа ещё у А`, [r.flatMap(p => p.world.errors), l.world.holdersAt(2010).includes('south'), l.world.holdersAt(2011).includes('south')], [[], false, true]);
}

console.log('Предпросмотр и публикация');
const row = o => new Proxy(o, { get: (x, k) => x[k] ?? '' });
const tab = (mark, evMark = '') => ({ base: [row({ 'Единица': 'U', 'Образование': 'A', 'Отметка': '' })], polities: ['A', 'B'].map(ID => row({ ID })), sources: [row({ ID: 's' })], fixes: [],
  states: [row({ ID: 'A', 'С года': '?', 'Самостоятельность': 'да' }), row({ ID: 'B', 'С года': '?', 'Самостоятельность': 'да' })], events: [row({ ID: 'E', 'Год': '2024', 'Источники': 's', 'Отметка': evMark })],
  changes: [row({ ID: 'C', 'Событие': 'E', 'От кого': 'A', 'Кому': 'B', 'Контур': 'x', 'Отметка': mark })], coverage: [row({ 'Территория': 'Т', 'Современность': 'проверено', 'P': 'изменений нет' })] });
const cnt = (x, publish) => toEngine(x, new Map(), { publish }).changes.length;
t('«ждёт подтверждения» у события: в предпросмотре есть, на сайт не идёт', [cnt(tab('', 'ждёт подтверждения'), false), cnt(tab('', 'ждёт подтверждения'), true)], [1, 0]);
t('«ждёт подтверждения» у перехода: то же', [cnt(tab('ждёт подтверждения'), false), cnt(tab('ждёт подтверждения'), true)], [1, 0]);
t('«не согласовано» → публикация остановлена', publishProblems(tab('не согласовано'), ['P']), ['не согласовано, changes: 1 (C)']);
t('всё проверено и согласовано → публиковать можно', publishProblems(tab(''), ['P']), []);
const raw = tab(''); raw.base[0]['Отметка'] = 'на проверку'; raw.coverage[0]['P'] = 'в работе';
t('непроверенная основа и неразобранная территория → публикация остановлена', publishProblems(raw, ['P']).length, 2);

const texts = o => missingTexts(row({ 'Название': 'Проба', 'Название (англ.)': 'Test', ...o }));
t('тексты события: только названия → хватает', texts({}), []);
t('  нет английского названия', texts({ 'Название (англ.)': '' }), ['Название (англ.)']);
t('  описание только на одном языке', [texts({ 'Описание': 'x' }), texts({ 'Описание (англ.)': 'x' })], [['Описание (англ.)'], ['Описание']]);

console.log('Площадь');
const A = [10, 59], B = [10.0808, 59], C = [12.0808, 61], Dd = [12, 61], N = [11.0808, 60];
const poly = r => ({ type: 'Polygon', coordinates: [r] });
const whole = areaKm2(poly([A, B, C, Dd, A])), parts = areaKm2(poly([A, B, N, A])) + areaKm2(poly([A, N, C, Dd, A]));
const ms = await mapshaper.applyCommands('-i a.json -each "k=this.area/1e6" -o o.csv', { 'a.json': { type: 'FeatureCollection', features: [[A, B, C, Dd, A], [A, B, N, A], [A, N, C, Dd, A]].map(r => ({ type: 'Feature', properties: {}, geometry: poly(r) })) } });
const m = ms['o.csv'].toString().trim().split('\n').slice(1).map(Number);
console.log(`  пример Codex: mapshaper ${m[0].toFixed(2)} → ${(m[1] + m[2]).toFixed(2)}; новая формула ${whole.toFixed(4)} → ${parts.toFixed(4)} км²`);
t('разрезание не меняет площадь (до 1 м²)', Math.abs(whole - parts) < 1e-6, true);
t('вся Земля = 510 065 622 км²', Math.round(areaKm2(poly([[-180, -90], [180, -90], [180, 90], [-180, 90], [-180, -90]]))), 510065622);
let seed = 5; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647; let worst = 0;
for (let i = 0; i < 2000; i++) { const y = -75 + 150 * rnd(), pts = [0, 1, 2, 3].map(k => [Math.cos(k * Math.PI / 2) * (0.2 + rnd() * 3), y + Math.sin(k * Math.PI / 2) * (0.2 + rnd() * 3)]); const f = rnd(), n = [pts[1][0] + f * (pts[2][0] - pts[1][0]), pts[1][1] + f * (pts[2][1] - pts[1][1])]; const a = areaKm2(poly([...pts, pts[0]])), b = areaKm2(poly([pts[0], pts[1], n, pts[0]])) + areaKm2(poly([pts[0], n, pts[2], pts[3], pts[0]])); worst = Math.max(worst, Math.abs(a - b)); }
t(`2000 случайных разрезов: наибольшее расхождение ${worst.toExponential(1)} км²`, worst < 1e-3, true);
console.log(`\nИтого: ${ok} прошло, ${fail} не прошло`); process.exit(fail ? 1 : 0);
