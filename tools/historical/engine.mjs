// =============================================================================
// engine.mjs — political history of land parcels. No geometry and no files here.
//
// Input:  parcels  [{ id, km2, unit, shapes:Set }]   pieces of land that are never cut again
//         base     { unit -> polity }                 who holds each unit today
//         states, events, changes                     rows of the registers (see tables.mjs)
// The holder of a parcel in year Y = today's holder with every change after Y undone,
// from late to early. All answers are for 31 December.
// =============================================================================
export const RESERVED = ['none', 'unknown', 'todo']; // no polity / holder unknown / not researched yet
export const THRESHOLD = 1000;  // km²
export const NEAR = 50;         // km²: at 950 … 1050 by outline the area from a source decides, else the owner

export function createWorld({ parcels, base, states, events, changes }) {
  const errors = [], warnings = [];
  const evById = new Map(events.map(e => [e.id, e]));
  const chg = changes.map((c, i) => ({ ...c, i, year: c.year ?? evById.get(c.event)?.year }));
  for (const c of chg) {
    if (!evById.has(c.event)) errors.push(`${c.id}: нет события ${c.event}`);
    if (c.year == null) errors.push(`${c.id}: нет года`);
  }
  // --- states of polities -----------------------------------------------------
  const stateRows = new Map();
  for (const s of states) (stateRows.get(s.polity) || stateRows.set(s.polity, []).get(s.polity)).push(s);
  for (const [p, rows] of stateRows) {
    rows.sort((a, b) => a.from - b.from);
    for (let i = 1; i < rows.length; i++) if (rows[i].from === rows[i - 1].from) errors.push(`${p}: два состояния с ${rows[i].from} года`);
    for (const s of rows) {
      if (s.end) continue;
      if (!stateRows.has(s.power)) errors.push(`${p}: неизвестная верховная власть «${s.power}»`);
      if (s.independent && s.power !== p && s.relation !== 'личная уния') errors.push(`${p}, ${s.from}: самостоятельное, но власть — ${s.power}`);
      if (!s.independent && s.power === p) errors.push(`${p}, ${s.from}: не самостоятельное, но верховная власть — оно само`);
    }
  }
  const stateAt = (p, y) => { let r = null; for (const s of stateRows.get(p) || []) if (s.from <= y) r = s; return r && !r.end ? r : null; };
  function powerAt(p, y) {
    const seen = new Set();
    while (!RESERVED.includes(p)) {
      const s = stateAt(p, y);
      if (!s || s.power === p) return p;
      if (seen.has(p)) { errors.push(`круг верховной власти: ${[...seen].join(' → ')}`); return p; }
      seen.add(p); p = s.power;
    }
    return p;
  }
  // Which outline the land is drawn in: its own, another polity's (show = "с <ID>"), or none
  function shownAt(p, y) {
    for (let n = 0; n < 9 && !RESERVED.includes(p); n++) { const s = stateAt(p, y); if (!s?.within) return p; p = s.within; }
    return p;
  }
  // --- holders of parcels --------------------------------------------------------
  const order = (a, b) => b.year - a.year || (b.order || 0) - (a.order || 0);
  const sorted = [...chg].sort(order);
  const bad = new Map();
  const history = parcels.map(p => {
    const h = [];                         // late → early: { c, from, to }
    const today = p.holder ?? base[p.unit] ?? 'todo'; // p.holder: corrected by fixes.tsv
    let holder = today;
    for (const c of sorted) {
      const inside = c.shape === 'всё' ? holder === c.to
        : c.units ? c.units.has(p.unit) : p.shapes.has(c.shape); // units: only while parcels are whole NE units
      if (!inside) continue;
      const prev = h[h.length - 1]?.c;
      if (prev && prev.year === c.year && (prev.order || 0) === (c.order || 0)) errors.push(`${c.id} и ${prev.id}: один участок, один год — укажи порядок`);
      if (holder !== c.to && c.to !== '*') {
        const k = `${c.id} (${c.year}): после него участок должен быть у «${c.to}», а по более поздним записям он у «${holder}»`;
        bad.set(k, (bad.get(k) || 0) + p.km2);
      }
      h.push({ c, from: c.from, to: c.to }); holder = c.from;
    }
    return { h, base: today };
  });
  for (const [k, km] of bad) (km >= 1 ? errors : warnings).push(`${k}: ${km.toFixed(1)} км²`);
  for (const c of chg) if (!history.some(x => x.h.some(y => y.c === c))) errors.push(`${c.id}: контур не попал ни на один участок`);
  const holderAt = (i, y) => { let o = history[i].base; for (const { c, from } of history[i].h) { if (c.year <= y) break; o = from; } return o; };
  const holdersAt = y => parcels.map((_, i) => holderAt(i, y));

  // Every holder needs a state on every year when something changed
  function checkHolders(from, to) {
    const years = new Set([from, to]);
    for (const c of chg) years.add(c.year).add(c.year - 1);
    for (const s of states) if (Number.isFinite(s.from)) years.add(s.from).add(s.from - 1);
    const seen = new Set(), idle = new Set();
    for (const y of years) if (y >= from && y <= to) {
      const held = new Set(holdersAt(y));
      for (const p of stateRows.keys()) { const s = stateAt(p, y); if (s && !s.hidden && !held.has(p) && ![...stateRows.keys()].some(q => stateAt(q, y)?.within === p || stateAt(q, y)?.power === p)) idle.add(`${p}: в ${y} году состояние есть, а земли нет`); }
    }
    warnings.push(...idle);
    for (const y of years) if (y >= from && y <= to) for (const o of new Set(holdersAt(y))) {
      if (RESERVED.includes(o) || seen.has(o)) continue;
      if (stateAt(o, y)?.hidden) { seen.add(o); errors.push(`${o}: владеет землёй в ${y} году, но помечено «на карте не показывать»`); }
      if (stateAt(o, y)) continue;
      seen.add(o); errors.push(`${o}: владеет землёй в ${y} году, но состояния на этот год нет`);
    }
  }
  // --- is a map needed for year y? ------------------------------------------------
  const isIndependent = (p, y, held) => { const s = stateAt(p, y); return Boolean(s && s.independent && !s.hidden && s.type !== 'феодальное владение' && held.has(p)); };
  // Event of the state row of year y that changed the supreme power over polity q
  function stateEvent(q, y) {
    let any;
    for (let n = 0; n < 9; n++) {
      const s = stateAt(q, y); if (!s) break;
      if (s.from === y) { const was = stateAt(q, y - 1); if (!was || was.power !== s.power) return s.event; any ??= s.event; }
      if (s.power === q) break; q = s.power;
    }
    return any;
  }
  // Which event of year y brought parcel i under its new supreme power p1. Later transfers
  // inside the same power (e.g. to one's own vassal) do not take the area over.
  function cause(i, y, before, p1) {
    const steps = history[i].h.filter(({ c }) => c.year === y).reverse();              // early → late
    let k = steps.length - 1;
    while (k >= 0 && powerAt(steps[k].from, y) === p1) k--;
    return k >= 0 ? steps[k].c.event : stateEvent(before, y);                          // or the old holder itself came under p1
  }
  // Area of an event at the threshold: from the source if every outline has one, else the owner's word
  function atThreshold(event, y, km2) {
    const cs = chg.filter(c => c.event === event && c.year === y), own = new Set(cs.flatMap(c => parcelsOf(c.id)));
    const total = [...own].reduce((s, i) => s + parcels[i].km2, 0);
    if (cs.length && cs.every(c => c.srcKm2) && Math.abs(total - km2) <= km2 * 0.01) { const src = cs.reduce((s, c) => s + c.srcKm2, 0); return { event, km2, src, need: src >= THRESHOLD, by: 'источник' }; }
    const word = evById.get(event)?.decision;
    if (word === 'да' || word === 'нет') return { event, km2, need: word === 'да', by: 'владелец' };
    return { event, km2, need: km2 >= THRESHOLD, by: null };                            // not decided yet
  }
  function decide(y) {
    const a = holdersAt(y - 1), b = holdersAt(y), byEvent = new Map();
    parcels.forEach((p, i) => {
      const p0 = powerAt(a[i], y - 1), p1 = powerAt(b[i], y);
      if (p0 === p1 || [p0, p1].some(x => x === 'unknown' || x === 'todo')) return;
      const ev = cause(i, y, a[i], p1) || '—';
      byEvent.set(ev, (byEvent.get(ev) || 0) + p.km2);
    });
    const ha = new Set(a), hb = new Set(b), reasons = [], near = [];
    for (const [ev, km] of byEvent) {
      const n = Math.abs(km - THRESHOLD) <= NEAR ? atThreshold(ev, y, km) : null;
      if (n) near.push(n);
      if (n ? n.need : km >= THRESHOLD) reasons.push({ kind: 'площадь', event: ev, km2: km });
    }
    for (const p of stateRows.keys()) {
      const i0 = isIndependent(p, y - 1, ha), i1 = isIndependent(p, y, hb);
      if (i0 !== i1) reasons.push({ kind: i1 ? 'появилось государство' : 'исчезло государство', polity: p });
    }
    return { year: y, byEvent, reasons, near };
  }
  // Maps of the period [from … to]: the edge map, every year with a reason, today's map
  function mapYears(from, to) {
    const decisions = new Map(), years = [from];
    for (let y = from + 1; y <= to; y++) { const d = decide(y); decisions.set(y, d); if (d.reasons.length) years.push(y); }
    if (!years.includes(to)) years.push(to);
    return { years, decisions };
  }
  // First map that shows a state of a polity (independence, power, name …); for land — shown.mjs
  function firstShownState(s, years) {
    const m = years.find(y => y >= s.from);
    if (m == null) return { map: null, why: 'нет более поздней карты' };
    if (s.hidden) return { map: null, why: 'на карте не показывается' };
    const now = [...(stateRows.get(s.polity) || [])].reverse().find(x => x.from <= m);
    return now === s ? { map: m, why: '' } : { map: null, why: `к карте ${m} года сменилось другим состоянием` };
  }
  const parcelsOf = id => parcels.map((_, i) => i).filter(i => history[i].h.some(({ c }) => c.id === id));
  const changesAt = i => history[i].h.map(({ c }) => c);
  return { errors, warnings, parcelsOf, changesAt, changes: chg, stateRows, stateAt, powerAt, shownAt, holderAt, holdersAt, checkHolders, decide, mapYears, firstShownState };
}
