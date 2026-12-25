// =============================================================================
// site.mjs — puts the historical maps next to the prehistoric ones in data/.
// Used by tools/build-data.mjs (the site) and by build.mjs (the preview). Nothing happens on
// the site until corrections/historical/publish.json names at least one period.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, REG, CACHE } from './paths.mjs';

// Names, card texts and events of the historical maps, by language (index.json: historicalTexts)
export const TEXTS = { ru: 'historical-ru.json', en: 'historical-en.json' };
export const readPublish = (reg = REG) => { const f = path.join(reg, 'publish.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).periods || [] : []; };

// The first year covered by the published periods, or null: from it on the site has no maps of the source
export function publishedFrom(reg = REG) {
  const p = readPublish(reg);
  if (!p.length) return null;
  const m = /^-?\d+–(-?\d+)$/.exec(p[p.length - 1]);
  if (!m) throw new Error(`publish.json: «${p[p.length - 1]}» — не период`);
  return Number(m[1]);
}
// rows: years of data/index.json; part: rows of the historical maps, which start with the early edge
export function mergeYears(rows, part) {
  const from = Math.min(...part.map(e => e.year));
  return [...rows.filter(e => !e.historical && e.year < from), ...part].sort((a, b) => a.year - b.year);
}
// Builds the published periods and copies them into dataDir. Returns their rows of index.json.
// Any problem in the registers throws, so the whole site build stops and data/ stays as it was
export function buildPublished(dataDir, oldYears = [], reg = REG) {
  const out = path.join(CACHE, 'site');
  try {
    execFileSync(process.execPath, [path.join(ROOT, 'tools', 'historical', 'build.mjs'), '--publish', '--reg', reg, '--out', out, '--site', 'none'], { stdio: 'inherit' });
  } catch { throw new Error('исторические карты не построены (причины — выше)'); }
  const part = JSON.parse(fs.readFileSync(path.join(out, 'index-part.json'), 'utf8'));
  const files = new Set([...part.flatMap(e => [e.file, e.land]), ...Object.values(TEXTS)]), from = Math.min(...part.map(e => e.year));
  for (const f of files) { fs.mkdirSync(path.dirname(path.join(dataDir, f)), { recursive: true }); fs.copyFileSync(path.join(out, f), path.join(dataDir, f)); }
  // maps that left the site: years of the source in the period and earlier historical ones
  for (const e of oldYears) if (e.historical || e.year >= from) for (const f of [e.file, e.land]) if (f && !files.has(f)) fs.rmSync(path.join(dataDir, f), { force: true });
  return part;
}
