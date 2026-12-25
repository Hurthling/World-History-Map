// =============================================================================
// timeline.js — the panel at the bottom of the page: which map is shown and how to get
// to another one (items С-38 and С-39).
//
//   - buttons: first, previous, play/pause, next, last map;
//   - "Map 12 of 55" — a button that opens the list of all maps, grouped by epoch
//     (CONFIG.epochs);
//   - a field for any year plus the BC / AD switch. If there is no map for that year, main.js
//     opens the last map before it, and a notice here says so, with a button for the next map.
// Keyboard: ← / → previous and next map, Home / End first and last, anywhere on the page
// except inside form fields and the list; Esc closes the list.
//
//   const timeline = createTimeline(rootElement, years, { onChange, onJump, onTogglePlay, onPause })
//     onChange(year) — open this map;  onJump(year) — the reader typed a year (any, never 0)
//     onPause()      — the reader started typing: stop autoplay
//   timeline.update({ year, asked, playing })   — reflect the current state (see state.js)
//   timeline.refreshTexts()                     — after a language change (then call update)
// =============================================================================

import { CONFIG } from './config.js';
import { formatYear, formatYearShort, formatYearIn, t } from './i18n.js';

export function createTimeline(root, years, { onChange, onJump, onTogglePlay, onPause }) {
  const $ = (sel) => root.querySelector(sel);
  const yearText = $('#year-readout');
  const stepBtn = $('#year-step');
  const listBox = $('#map-list');
  const firstBtn = $('#btn-first');
  const prevBtn = $('#btn-prev');
  const playBtn = $('#btn-play');
  const nextBtn = $('#btn-next');
  const lastBtn = $('#btn-last');
  const form = $('#year-form');
  const input = $('#year-input');
  const eraButtons = { bc: $('#era-bc'), ad: $('#era-ad') };
  const notice = $('#year-notice');

  const list = years.map(y => y.year);
  const last = list.length - 1;
  let now = { year: null, asked: null, playing: false }; // what update() showed last
  let currentIndex = 0;
  let era = 'ad';

  // --- Moving between maps ------------------------------------------------------
  function go(index) {
    const i = Math.max(0, Math.min(last, index));
    if (i !== currentIndex) onChange(list[i]);
  }
  firstBtn.addEventListener('click', () => go(0));
  prevBtn.addEventListener('click', () => go(currentIndex - 1));
  nextBtn.addEventListener('click', () => go(currentIndex + 1));
  lastBtn.addEventListener('click', () => go(last));
  playBtn.addEventListener('click', () => onTogglePlay());

  const KEYS = {
    ArrowLeft: () => go(currentIndex - 1), ArrowRight: () => go(currentIndex + 1),
    Home: () => go(0), End: () => go(last),
  };
  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || !KEYS[e.key]) return; // Alt+← is the browser's "back"
    if (e.target.closest('input, select, textarea, #map-list')) return;
    KEYS[e.key]();
    e.preventDefault();
  });

  // --- List of maps by epoch ------------------------------------------------------
  function buildList() {
    listBox.replaceChildren();
    CONFIG.epochs.forEach(({ key, from }, i) => {
      const until = CONFIG.epochs[i + 1]?.from ?? Infinity;
      const maps = list.filter(y => y >= from && y < until);
      if (!maps.length) return;
      const title = document.createElement('h2');
      title.textContent = t(key);
      const box = document.createElement('div');
      box.className = 'map-list-years';
      for (const year of maps) {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.year = year;
        b.textContent = formatYearShort(year);
        b.addEventListener('click', () => { closeList(true); go(list.indexOf(year)); });
        box.appendChild(b);
      }
      listBox.append(title, box);
    });
    markCurrent();
  }

  function markCurrent() {
    listBox.querySelectorAll('button').forEach(b => {
      if (Number(b.dataset.year) === now.year) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
  }

  function openList() {
    // The list lies over the map, above the panel: never taller than the room there
    listBox.style.maxHeight = `${Math.max(120, Math.min(460, root.getBoundingClientRect().top - 16))}px`;
    listBox.hidden = false;
    stepBtn.setAttribute('aria-expanded', 'true');
    const current = listBox.querySelector('[aria-current]');
    current?.scrollIntoView({ block: 'center' });
    current?.focus({ preventScroll: true });
  }

  function closeList(returnFocus) {
    if (listBox.hidden) return;
    listBox.hidden = true;
    stepBtn.setAttribute('aria-expanded', 'false');
    if (returnFocus) stepBtn.focus();
  }

  stepBtn.addEventListener('click', () => (listBox.hidden ? openList() : closeList(true)));
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeList(true); });
  // Capture phase: the map keeps its own mouse events to itself
  document.addEventListener('pointerdown', (e) => {
    if (!listBox.contains(e.target) && !stepBtn.contains(e.target)) closeList(false);
  }, true);

  // --- Typing a year ----------------------------------------------------------------
  function setEra(value) {
    era = value;
    for (const [key, b] of Object.entries(eraButtons)) b.setAttribute('aria-pressed', String(key === era));
  }
  for (const [key, b] of Object.entries(eraButtons)) {
    b.addEventListener('click', () => { onPause(); setEra(key); });
  }
  input.addEventListener('focus', () => { onPause(); input.select(); });
  input.addEventListener('input', () => { if (input.hasAttribute('aria-invalid')) showNotice(); });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const digits = input.value.replace(/\s/g, ''); // "123 000" is fine
    if (!/^\d+$/.test(digits)) { showError('yearInvalid'); return; }
    const n = Number(digits);
    if (n === 0) { showError('yearZero'); return; }
    input.blur(); // hides the phone's keyboard, so the map is visible
    onJump(era === 'bc' ? -n : n);
    syncForm();
    showNotice();
  });

  // The field keeps a typed year only while the notice about it is shown
  function syncForm() {
    input.value = now.asked == null ? '' : String(Math.abs(now.asked));
    setEra((now.asked ?? now.year) < 0 ? 'bc' : 'ad');
  }

  function showError(key) {
    input.setAttribute('aria-invalid', 'true');
    notice.replaceChildren(t(key));
    notice.classList.add('is-error');
    notice.hidden = false;
    input.focus();
  }

  // "No map for 1919. Showing 1914 … Next: 1920"
  function showNotice() {
    input.removeAttribute('aria-invalid');
    notice.classList.remove('is-error');
    const { year, asked } = now;
    notice.hidden = asked == null;
    if (asked == null) { notice.replaceChildren(); return; }
    const key = asked < list[0] ? 'shownFirst'
      : currentIndex === last ? 'shownLast'
      : years[currentIndex].historical ? 'shownHistorical' // valid until the next map
      : 'shownPrevious';
    const text = `${t('noMapFor', { year: formatYearIn(asked, 'For') })} ${t(key, { year: formatYearIn(year, 'Of') })}`;
    const parts = [text];
    if (currentIndex < last) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = t('nextMapIs', { year: formatYearShort(list[currentIndex + 1]) });
      b.addEventListener('click', () => go(currentIndex + 1));
      parts.push(' ', b);
    }
    notice.replaceChildren(...parts);
  }

  // --- Reflecting the state -----------------------------------------------------------
  function update({ year, asked, playing }) {
    const moved = year !== now.year || asked !== now.asked;
    now = { year, asked, playing };
    currentIndex = list.indexOf(year);
    yearText.textContent = formatYear(year);
    stepBtn.textContent = t('mapStep', { i: currentIndex + 1, n: list.length });
    firstBtn.disabled = prevBtn.disabled = currentIndex === 0;
    nextBtn.disabled = lastBtn.disabled = currentIndex === last;
    playBtn.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-label', t(playing ? 'pause' : 'play'));
    playBtn.setAttribute('title', t(playing ? 'pause' : 'play'));
    markCurrent();
    showNotice();
    if (moved) syncForm(); // not on pause or a language change: the reader may be typing
  }

  function refreshTexts() {
    input.placeholder = t('yearPlaceholder');
    buildList();
  }
  refreshTexts();

  return {
    update,
    refreshTexts,
    nextYear(year) { const i = list.indexOf(year); return i < last ? list[i + 1] : null; },
    firstYear: list[0],
    lastYear: list[last],
  };
}
