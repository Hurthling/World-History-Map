// =============================================================================
// i18n.js — translations.
//
// Two kinds of texts:
//   1. Interface texts (buttons, labels): translations/ui/<lang>.json
//      Use t('key') or t('key', { n: 5 }) for texts with placeholders {n}.
//   3. Notes shown in the country card (our culture zones):
//      translations/notes/<lang>.json, key = NOTE field of the zone. Use note('key').
//   2. Country / region names: translations/names/<lang>.json
//      A simple map "English name" -> "translated name".
//      Use placeName('Ottoman Empire'). If no translation exists, the
//      English name from the data is shown (so partial translations are fine).
//
// To add a language: see translations/README.md
// =============================================================================

import { CONFIG } from './config.js';

let ui = {};          // current interface texts
let uiFallback = {};  // English interface texts (used for missing keys)
let names = {};       // current name translations
let notes = {};       // current notes for culture zones
let notesFallback = {};
let extraFiles = {};  // names, card texts and events of the historical maps: { lang: file }
const NO_EXTRA = { names: {}, notes: {}, events: {} };
let extra = NO_EXTRA;
let defaults = { lastYear: '…' }; // values for {placeholders} known only after the data are loaded
let currentLang = CONFIG.fallbackLanguage;
let languages = [];

async function loadJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

// List of languages offered in the switcher
export async function loadLanguages() {
  languages = await loadJson(CONFIG.paths.languages);
  uiFallback = await loadJson(CONFIG.paths.ui(CONFIG.fallbackLanguage));
  try { notesFallback = await loadJson(CONFIG.paths.notes(CONFIG.fallbackLanguage)); } catch { notesFallback = {}; }
  return languages;
}

// Pick the starting language: saved choice -> browser language -> fallback
export function pickInitialLanguage(saved) {
  const codes = languages.map(l => l.code);
  if (saved && codes.includes(saved)) return saved;
  for (const pref of navigator.languages || [navigator.language]) {
    const code = String(pref).slice(0, 2).toLowerCase();
    if (codes.includes(code)) return code;
  }
  return CONFIG.fallbackLanguage;
}

export async function setLanguage(lang) {
  ui = lang === CONFIG.fallbackLanguage ? uiFallback : await loadJson(CONFIG.paths.ui(lang));
  try {
    names = await loadJson(CONFIG.paths.names(lang));
  } catch {
    names = {}; // no name translations for this language yet — that's fine
  }
  try {
    notes = lang === CONFIG.fallbackLanguage ? notesFallback : await loadJson(CONFIG.paths.notes(lang));
  } catch {
    notes = {};
  }
  await loadExtra(lang);
  currentLang = lang;
  document.documentElement.lang = lang;
}

async function loadExtra(lang) {
  extra = NO_EXTRA;
  const file = extraFiles[lang] || extraFiles[CONFIG.fallbackLanguage];
  if (!file) return;
  try { extra = { ...NO_EXTRA, ...await loadJson(file) }; } catch { /* English names are shown */ }
}

// After data/index.json is loaded: the last year of the timeline and the texts of historical maps
export async function setDataTexts({ lastYear, files }) {
  defaults = { lastYear };
  extraFiles = files;
  await loadExtra(currentLang);
}

export function getLanguage() {
  return currentLang;
}

// Interface text by key, with {placeholders}
export function t(key, params = {}) {
  const text = ui[key] ?? uiFallback[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? defaults[k] ?? `{${k}}`));
}

// Country / region name in the current language (falls back to English)
export function placeName(englishName) {
  if (!englishName) return '';
  return extra.names[englishName] || names[englishName] || englishName;
}

// Note text for a culture zone (falls back to English; empty if none)
export function note(key) {
  if (!key) return '';
  return extra.notes[key] || notes[key] || notesFallback[key] || '';
}

// Events that changed a historical map since the previous one: [{ years, name, text }]
export function mapEvents(year) {
  return extra.events[year] || [];
}

export function hasTranslatedName(englishName) {
  return Boolean(extra.names[englishName] || names[englishName]);
}

// Year as text: -500 -> "500 BC", 1492 -> "1492 AD" (format comes from ui file)
export function formatYear(year, form = '') {
  const abs = Math.abs(year);
  const n = abs >= 10000
    ? new Intl.NumberFormat(currentLang).format(abs)
    : String(abs);
  return t(`year${year < 0 ? 'BC' : 'AD'}${form}`, { n });
}

// Year inside a sentence, in the form its language needs (Russian cases):
// form "For" -> "на 1919 год", "Of" -> "карта 1914 года"
export function formatYearIn(year, form) {
  return formatYear(year, form);
}

// Year without "AD", for the list of maps and "Next: 1920"
export function formatYearShort(year) {
  return year < 0 ? formatYear(year) : String(year);
}

// Fills every element that has data-i18n="key" with the translated text
export function applyToDocument(root = document) {
  root.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  root.querySelectorAll('[data-i18n-label]').forEach(el => {
    el.setAttribute('aria-label', t(el.dataset.i18nLabel));
    el.setAttribute('title', t(el.dataset.i18nLabel));
  });
  document.title = t('appTitle');
}
