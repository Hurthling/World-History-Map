// =============================================================================
// about.js — the collapsible panel "About this map" (item С-40) and the short mark under the year.
//
// The panel says how the map was made and what it does not show:
//   historical map        the events that changed the map since the previous one
//   finds / probability   that the map is drawn from finds / from probabilities
//   map of the source     that it has not been checked and may be wrong
// and then the notes: draft, day of the year, sea level, coastline, rivers, vanished lakes.
// The mark ("Draft", "Not checked", "Preliminary") keeps the warning visible when the panel is closed.
//
//   const about = createAboutPanel(panelElement, markElement)
//   about.update(year)      — also after a language change
// =============================================================================

import * as data from './data.js';
import { t, formatYearIn, formatYearShort, mapEvents } from './i18n.js';
import { storage } from './state.js';

const SAVED = 'aboutOpen';
const SMALL_SCREEN = '(max-width: 640px), (max-height: 500px)'; // phones, also held sideways

export function createAboutPanel(el, mark) {
  const body = el.querySelector('.about-body');
  let shown = null;

  // Open on a computer, closed on a phone, until the reader chooses. The click is what counts as
  // a choice: the "toggle" event would also come from the line below
  const saved = storage.get(SAVED);
  el.open = saved != null ? saved === '1' : !window.matchMedia(SMALL_SCREEN).matches;
  el.querySelector('summary').addEventListener('click', () => storage.set(SAVED, el.open ? '0' : '1'));

  function update(year) {
    const markKey = markFor(year);
    mark.textContent = markKey ? t(markKey) : '';
    mark.hidden = !markKey;
    body.replaceChildren(...content(year));
    if (year !== shown) el.scrollTop = 0;
    shown = year;
    el.hidden = false;
  }
  return { update };
}

function markFor(year) {
  const draft = data.draftNoteFor(year);
  if (data.isHistorical(year)) return draft ? 'markPreliminary' : null;
  if (draft) return 'markDraft';
  return data.mapMode(year) ? null : 'markUnchecked';
}

function content(year) {
  const mode = data.mapMode(year);
  const draft = data.draftNoteFor(year);
  const main = data.isHistorical(year) ? eventList(year)
    : [para(t(mode === 'finds' ? 'aboutFinds' : mode === 'probability' ? 'aboutProbability' : 'aboutSource'))];
  return [...main, ...(draft ? [para(t(draft), 'about-draft')] : []), ...notes(year).map(text => para(text, 'about-note')), ...lakeList(year)];
}

// What changed since the previous map. The earliest historical map has a map of the source
// before it: the events before it have not been worked through yet
function eventList(year) {
  const events = mapEvents(year);
  const before = data.previousYear(year);
  const known = before != null && data.isHistorical(before);
  if (!events.length || !known) return [para(known ? t('aboutNoEvents', { year: formatYearIn(before, 'Of') }) : t('aboutEarliest'))];
  const h = document.createElement('h2');
  h.textContent = t('aboutEvents', { year: formatYearIn(before, 'Of') });
  const ul = document.createElement('ul');
  ul.className = 'about-events';
  for (const e of events) {
    const li = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = `${e.years.map(formatYearShort).join(', ')} — ${e.name}`;
    li.append(name);
    if (e.text) li.append(para(e.text));
    ul.append(li);
  }
  return [h, ul];
}

// Day of the year (historical maps), sea level, coastline (one key or a list), rivers
function notes(year) {
  const level = data.seaLevelFor(year);
  const out = [];
  if (data.isHistorical(year) && !data.draftNoteFor(year)) out.push(t('mapDate'));
  if (level != null) out.push(t('seaLevel', { m: Math.abs(level) }));
  for (const key of [].concat(data.coastNoteFor(year) || [])) out.push(t(key));
  // Rivers and lakes are today's: say so on maps before our era. Vanished lakes follow as a list
  if (year < 0) out.push(t(`riversModern${level != null ? 'Extended' : ''}${data.lakesFor(year).length ? 'Lakes' : ''}`));
  return out;
}

// Vanished lakes drawn on the map (item С-42), one line each
function lakeList(year) {
  const lakes = data.lakesFor(year);
  if (!lakes.length) return [];
  const ul = document.createElement('ul');
  ul.className = 'about-lakes about-note';
  for (const name of lakes) {
    const li = document.createElement('li');
    li.textContent = t(`lake-${name}`);
    ul.append(li);
  }
  return [ul];
}

function para(text, cls = '') {
  const p = document.createElement('p');
  p.className = cls;
  p.textContent = text;
  return p;
}
