// =============================================================================
// build-data.mjs — prepares map data for the site.
//
// What it does:
//   1. Takes the raw GeoJSON maps from the "historical-basemaps" project
//      (https://github.com/aourednik/historical-basemaps, GPL-3.0).
//      If they are not present locally, it downloads them with `git clone`.
//   2. Builds ancient coastlines for years listed in corrections/sea-levels.json
//      (see tools/coast.mjs) → data/coast/land_<year>.json
//   3. Applies our own fixes from corrections/corrections.json, including new
//      culture zones from corrections/shapes/ (see tools/corrections.mjs and
//      docs/procedures/ref-format.md). New zones are cut to the land of that year.
//   4. Simplifies every map (drops excess detail) so the site loads fast.
//   5. Saves each map as compact TopoJSON into  data/borders/
//   6. Writes data/index.json — the list of available years (the timeline
//      is built from this file).
//   7. Copies a world land outline (Natural Earth via the "world-atlas"
//      npm package) to data/land.json — used as the background under borders.
//   8. Builds rivers and lakes (data/hydro.json) and, for ancient coastlines,
//      river extensions over the exposed sea floor (see tools/hydro.mjs).
//   9. On "probability" maps (map 1) cuts out places where zones of different
//      species or cultures overlap (see tools/overlaps.mjs), and trims source
//      shapes to today's land (their coast is glacial; item 1-30).
//  10. Historical maps (tools/historical/) replace the source maps of the periods named in
//      corrections/historical/publish.json. While that list is empty, nothing is done.
//
// Run:   npm install        (once)
//        npm run build-data
//
// Options (environment variables):
//   SOURCE_DIR   folder with world_*.geojson files (default: tools/.cache/...)
//   SIMPLIFY     share of points to keep, e.g. "8%" (default below)
//   YEARS        partial build (С-18, 30.11.2026): only these maps, e.g. YEARS=-5000,-6000.
//                Their coast, shelf rivers, reviewed parts and borders are rebuilt; the files
//                of other years in data/ stay as they are, and so do the shared files that do
//                not depend on the year (data/land.json, data/hydro.json); the rows of other
//                years in data/index.json are taken from the previous index.json. The registry
//                checks run as always (every map); colour checks — for the maps being built.
//                Without YEARS — the full build. Used by tools/build-local.sh.
//   HISTORICAL=1 only the historical maps (tools/historical/): no other map or shared file is rebuilt.
//                The full build makes them too; a build with YEARS leaves them as they are
//   NO_ZONE_CACHE=1  do not use the cache of finished zones (tools/.cache/zone-clips, С-19)
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import mapshaper from 'mapshaper';
import * as topojson from 'topojson-client';
import { loadCorrections, applyEdits, buildZones } from './corrections.mjs';
import { buildCoasts, flatLand } from './coast.mjs';
import { buildHydro } from './hydro.mjs';
import { buildOverlaps } from './overlaps.mjs';
import { checkColors } from './check-colors.mjs';
import { checkZones } from './check-zones.mjs';
import { checkRegistryColors } from './check-registry-colors.mjs';
import { openZoneCache, sha1 } from './zone-cache.mjs';
import { publishedFrom, buildPublished, mergeYears, TEXTS } from './historical/site.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = path.join(ROOT, 'tools', '.cache', 'historical-basemaps');
const SOURCE_DIR = process.env.SOURCE_DIR || path.join(CACHE, 'geojson');
const SIMPLIFY = process.env.SIMPLIFY || '8%';
const OUT_DIR = path.join(ROOT, 'data', 'borders');
const PATCHED_DIR = path.join(ROOT, 'tools', '.cache', 'patched');
const CORRECTIONS = path.join(ROOT, 'corrections', 'corrections.json');
const SHAPES_DIR = path.join(ROOT, 'corrections', 'shapes');
const SEA_LEVELS = path.join(ROOT, 'corrections', 'sea-levels.json');
const COAST_DIR = path.join(ROOT, 'data', 'coast');
const REVIEWED = path.join(ROOT, 'corrections', 'reviewed.json');
const REGIONS_DIR = path.join(ROOT, 'corrections', 'regions');
const COLORS = path.join(ROOT, 'corrections', 'colors.json');
const SOURCE_REPO = 'https://github.com/aourednik/historical-basemaps.git';
const INDEX = path.join(ROOT, 'data', 'index.json');
// Finished zones from the previous build (С-19, tools/zone-cache.mjs); NO_ZONE_CACHE=1 — without it
const ZONE_CACHE_DIR = path.join(ROOT, 'tools', '.cache', 'zone-clips');
const NO_ZONE_CACHE = /^(1|true|yes)$/i.test(process.env.NO_ZONE_CACHE || '');

const HISTORICAL = /^(1|true|yes)$/i.test(process.env.HISTORICAL || '');
const HIST_FROM = publishedFrom(); // first year of the published historical periods, or null
if (HISTORICAL && HIST_FROM === null) { console.error('HISTORICAL: no periods in corrections/historical/publish.json'); process.exit(1); }
// Partial build (YEARS, С-18): a Set of years, or null for the full build
const ONLY = (() => {
  const v = (process.env.YEARS || '').trim();
  if (HISTORICAL) { if (v) { console.error('HISTORICAL and YEARS: give one of them'); process.exit(1); } return new Set(); }
  if (!v) return null;
  const list = v.split(/[\s,]+/).filter(Boolean);
  const bad = list.filter(x => !/^-?\d+$/.test(x));
  if (bad.length) { console.error(`YEARS: not a year: ${bad.join(', ')}`); process.exit(1); }
  return new Set(list.map(Number));
})();

// Properties kept from the source data (everything else is dropped).
// NAME             — name of the country / region / culture
// SUBJECTO         — the power that controls it (used for colouring)
// PARTOF           — larger cultural area it belongs to
// BORDERPRECISION  — 1 approximate, 2 moderately precise, 3 legally defined
// NOTE             — (our zones) key of an explanatory note, text in translations/notes/<lang>.json
// SOURCES          — (our zones) sources, separated by " | ": "text — url", "text" or "url" (src/infopanel.js)
// KIND             — (our zones) "uninhabited" for land nobody had reached yet
// GROUP            — (our zones) colour group: zones with the same GROUP share one colour; not shown in the card
// AREA             — (our zones) name of one area inside a group of areas: NAME is then the
//                    group's common name (map label), AREA is the card title (e.g. NAME
//                    "Foragers of Australia", AREA "Foragers of the Kimberley")
// SPECIES          — (map 1) human species of the zone: sapiens, neanderthal, denisovan, erectus,
//                    floresiensis, luzonensis, unknown — the main colour (src/colors.js)
// CULTURE          — (map 1) archaeological culture: a shade of the species colour
// PARTS            — (overlaps, tools/overlaps.mjs) selection keys of the two overlapping zones
// COLOR            — (our zones) colour number in the common palette, set by hand in
//                    corrections/colors.json (by GROUP, else NAME); else the colour comes from a hash
const KEEP_FIELDS = ['NAME', 'SUBJECTO', 'PARTOF', 'BORDERPRECISION', 'NOTE', 'SOURCES', 'KIND', 'GROUP', 'AREA', 'SPECIES', 'CULTURE', 'PARTS', 'COLOR'];
// Fields used only by some of our zones: dropped where empty
const OPTIONAL_FIELDS = ['GROUP', 'AREA', 'SPECIES', 'CULTURE', 'PARTS', 'COLOR'];

// Interface texts: the build checks that every vanished lake has one (С-42)
const UI_TEXTS = Object.fromEntries(['ru', 'en'].map(l => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'translations', 'ui', `${l}.json`), 'utf8'))]));

// Broken characters in the source data ("\uFFFD" = unreadable letter).
// Add new pairs here if the build reports more of them.
const TEXT_FIXES = {
  'Arag\uFFFDn': 'Aragón',
  'Monte Alb\uFFFDn': 'Monte Albán',
  'Teotihuac\uFFFDn': 'Teotihuacán',
};

function fixTexts(topo, year) {
  for (const g of topo.objects.borders.geometries) {
    for (const key of KEEP_FIELDS) {
      const v = g.properties?.[key];
      if (typeof v !== 'string') continue;
      if (TEXT_FIXES[v]) g.properties[key] = TEXT_FIXES[v];
      else if (v.includes('\uFFFD')) console.warn(`  ! ${year}: broken text "${v}" — add it to TEXT_FIXES`);
    }
  }
}

function ensureSource() {
  if (fs.existsSync(SOURCE_DIR)) return;
  console.log(`Source not found, downloading ${SOURCE_REPO} ...`);
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  execFileSync('git', ['clone', '--depth', '1', SOURCE_REPO, CACHE], { stdio: 'inherit' });
}

// "world_bc3000.geojson" -> -3000, "world_1492.geojson" -> 1492
function yearFromFilename(file) {
  const m = /^world_(bc)?(\d+)\.geojson$/.exec(file);
  if (!m) return null;
  return m[1] ? -Number(m[2]) : Number(m[2]);
}

// Today's land as flat outlines (cut at the date line, see flatLand in coast.mjs)
async function modernLand() {
  const t = JSON.parse(fs.readFileSync(path.join(ROOT, 'node_modules', 'world-atlas', 'land-50m.json'), 'utf8'));
  return flatLand(topojson.feature(t, t.objects.land));
}

// Today's land written once to a file, for mapshaper -clip (item 1-30)
let modernLandPath = null;
function modernLandFile(land) {
  if (!modernLandPath) {
    fs.mkdirSync(PATCHED_DIR, { recursive: true });
    modernLandPath = path.join(PATCHED_DIR, '_modern_land.geojson');
    fs.writeFileSync(modernLandPath, JSON.stringify(land));
  }
  return modernLandPath;
}

// Every map the build makes: source files plus years without a source map
// (reviewed.json → "noSource", e.g. map 6000: built from our zones only, starting from empty land)
function allMaps() {
  const files = fs.readdirSync(SOURCE_DIR)
    .map(f => ({ file: f, year: yearFromFilename(f) }))
    .filter(x => x.year !== null);
  for (const year of reviewed.noSource || []) {
    if (!files.some(x => x.year === year)) files.push({ file: null, year });
  }
  // Years of the published historical periods: their maps come from tools/historical/
  return files.filter(x => HIST_FROM === null || x.year < HIST_FROM).sort((a, b) => a.year - b.year);
}

async function buildBorders(coasts, land, riversExt) {
  if (!ONLY) fs.rmSync(OUT_DIR, { recursive: true, force: true });
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const all = allMaps();
  const files = ONLY ? all.filter(x => ONLY.has(x.year)) : all;

  const rules = loadCorrections(CORRECTIONS);
  const colors = fs.existsSync(COLORS) ? JSON.parse(fs.readFileSync(COLORS, 'utf8')).colors || {} : {};
  const usedColors = new Set();
  fs.mkdirSync(PATCHED_DIR, { recursive: true });

  const years = [];
  for (const { file, year } of files) {
    const outName = `world_${year}.json`; // negative years keep the minus sign
    const outPath = path.join(OUT_DIR, outName);

    // Apply our corrections to the raw map, save a patched copy, build from it
    const raw = file
      ? JSON.parse(fs.readFileSync(path.join(SOURCE_DIR, file), 'utf8'))
      : { type: 'FeatureCollection', features: [] };
    const report = applyEdits(raw, year, rules);
    const yearLand = coasts[year]?.geojson || land;
    const cache = openZoneCache(ZONE_CACHE_DIR, year, NO_ZONE_CACHE);
    // A build stopped from outside (tools/build-local.sh: time is up) keeps the zones made so far
    const onStop = () => { cache.save(false); process.exit(143); };
    process.once('SIGTERM', onStop);
    const zones = await buildZones(year, rules, { shapesDir: SHAPES_DIR, land: yearLand, cache, landKey: sha1(JSON.stringify(yearLand)) });
    process.removeListener('SIGTERM', onStop);
    cache.save(true);
    report.push(...zones.report);
    // "Probability" maps (map 1): overlapping species / cultures become separate striped shapes
    if (probabilityYears.includes(year)) {
      const overlaps = await buildOverlaps(zones.features);
      zones.features.push(...overlaps.features);
      report.push(...overlaps.report);
    }
    // Colours set by hand (corrections/colors.json): by GROUP, else by NAME
    for (const f of zones.features) {
      const key = f.properties.GROUP || f.properties.NAME;
      if (key in colors) { f.properties.COLOR = colors[key]; usedColors.add(key); }
    }
    for (const f of zones.features) for (const k of KEEP_FIELDS) if (!(k in f.properties)) f.properties[k] = null;
    const zonesPath = path.join(PATCHED_DIR, `zones_${year}.geojson`);
    fs.writeFileSync(zonesPath, JSON.stringify({ type: 'FeatureCollection', features: zones.features }));
    for (const f of raw.features) {
      f.properties = f.properties || {};
      for (const k of KEEP_FIELDS) if (!(k in f.properties)) f.properties[k] = null;
    }
    const patchedPath = path.join(PATCHED_DIR, file || `world_${year}_empty.geojson`);
    fs.writeFileSync(patchedPath, JSON.stringify(raw));

    // Source map is simplified; our zones are added afterwards unchanged
    // (drawn on top, in the order of corrections.json)
    // A year without a source map (map 6000): our zones are the whole map
    const cmd = !raw.features.length ? [
      `-i "${zonesPath}" name=borders`,
      `-filter-fields ${KEEP_FIELDS.join(',')}`,
      `-o "${outPath}" format=topojson quantization=100000`,
    ].join(' ') : [
      `-i "${patchedPath}" name=borders`,
      `-filter-fields ${KEEP_FIELDS.join(',')}`,
      // "Probability" maps (map 1) have today's coast: trim source shapes to today's land,
      // otherwise their glacial-age coast sticks out into the sea (item 1-30). Done before
      // simplifying, so that the detailed coast of today's land is simplified too
      ...(!coasts[year] && probabilityYears.includes(year) ? [`-clip "${modernLandFile(land)}"`] : []),
      `-simplify ${SIMPLIFY} keep-shapes`,
      // Maps with an ancient coastline: trim source shapes to that coast, so that
      // bits of today's coast do not stick out into the ancient sea
      ...(coasts[year] ? [`-clip "${path.join(ROOT, 'data', coasts[year].file)}"`] : []),
      ...(zones.features.length ? [
        `-i "${zonesPath}" name=zones`,
        `-filter-fields ${KEEP_FIELDS.join(',')}`,
        `-merge-layers target=borders,zones name=borders force`,
      ] : []),
      `-o "${outPath}" format=topojson quantization=100000`,
    ].join(' ');
    await mapshaper.runCommands(cmd);

    const topo = JSON.parse(fs.readFileSync(outPath, 'utf8'));
    fixTexts(topo, year);
    // Some fields are used only by a few of our zones: drop the empty ones elsewhere
    for (const g of topo.objects.borders.geometries) {
      for (const k of OPTIONAL_FIELDS) if (g.properties && g.properties[k] == null) delete g.properties[k];
    }
    fs.writeFileSync(outPath, JSON.stringify(topo));
    const geoms = topo.objects.borders.geometries;
    const names = [...new Set(geoms.map(g => g.properties?.NAME).filter(Boolean))].sort();
    const kb = Math.round(fs.statSync(outPath).size / 1024);
    console.log(`${String(year).padStart(8)}  ${String(geoms.length).padStart(4)} shapes  ${String(kb).padStart(5)} KB`);
    for (const line of report) console.log(`          fix ${line}`);
    if (cache.stats.hits + cache.stats.made) console.log(`          zone cache: ${cache.stats.hits} reused, ${cache.stats.made} made${NO_ZONE_CACHE ? ' (cache off)' : ''}`);
    const entry = { year, file: `borders/${outName}`, count: names.length };
    if (coasts[year]) {
      entry.land = coasts[year].file;
      if (coasts[year].level != null) entry.seaLevel = coasts[year].level;
    }
    if (riversExt[year]) entry.riversExt = riversExt[year];
    // Vanished lakes of this year (cut out of the land): the page draws them over today's rivers (item 3-205)
    const lakeNames = (seaLevels.lakes || {})[year] || [];
    if (lakeNames.length) {
      const lakeFeatures = lakeNames.flatMap(n => {
        const g = JSON.parse(fs.readFileSync(path.join(ROOT, 'corrections', 'lakes', n + '.geojson'), 'utf8'));
        return (g.type === 'FeatureCollection' ? g.features : [g]).map(f => ({ type: 'Feature', properties: { name: n }, geometry: f.geometry }));
      });
      const lakeFile = `coast/lakes_${year}.json`;
      fs.writeFileSync(path.join(ROOT, 'data', lakeFile), JSON.stringify({ type: 'FeatureCollection', features: lakeFeatures }));
      entry.vanishedLakes = lakeFile;
    }
    // Names of the vanished lakes for the panel "About this map" (С-42): 'agassiz-8000' -> 'agassiz';
    // sea-* is the sea, not a lake; "lakeNotes" — lakes drawn by a local sea level
    const lakes = [...lakeNames.filter(n => !n.startsWith('sea-')).map(n => n.replace(/-\d+$/, '')), ...((seaLevels.lakeNotes || {})[year] || [])];
    if (lakes.length) entry.lakes = lakes;
    for (const n of lakes) for (const [lang, texts] of Object.entries(UI_TEXTS)) {
      if (!texts[`lake-${n}`]) console.warn(`  ! lakes: no text "lake-${n}" in translations/ui/${lang}.json (map ${year})`);
    }
    if (reviewedYears.includes(year)) entry.reviewed = true;
    if (reviewedAreas[year]) { entry.reviewedArea = reviewedAreas[year].file; entry.reviewedNote = reviewedAreas[year].note; }
    if (probabilityYears.includes(year)) entry.mode = 'probability';
    // Zones of the source still shown on a map drawn by us: the line at the bottom must name the source (С-43)
    const sourceZones = [...new Set(raw.features.map(f => (f.properties.NAME || '').trim()).filter(Boolean))].sort();
    if ((reviewedYears.includes(year) || probabilityYears.includes(year)) && sourceZones.length) {
      entry.sourceZones = sourceZones.length;
      console.log(`          source zones left: ${sourceZones.join('; ')}`);
    }
    if (coastNotes[year]) entry.coastNote = coastNotes[year];
    // A map still being reviewed (from map 5000): "Draft: reviewed …" under the year (item 5000bc-1)
    if (draftNotes[year]) entry.draftNote = draftNotes[year];
    years.push(entry);
    // Neighbouring zones of similar colour, repeated colours (reviewed maps only)
    if (reviewedYears.includes(year)) {
      const area = reviewedAreas[year] ? JSON.parse(fs.readFileSync(path.join(ROOT, 'data', reviewedAreas[year].file), 'utf8')) : null;
      for (const line of checkColors(topo, area)) console.log(`          colour ${line}`);
      // С-16, part 3: zones of this (reviewed) map coloured by the hash of their name
      // instead of corrections/colors.json — "Нет данных", ice and sea are not zones, skip them
      const hashColoured = new Set();
      for (const g of topo.objects.borders.geometries) {
        const p = g.properties || {};
        if (!p.NAME || p.KIND || p.SPECIES || p.COLOR != null) continue;
        hashColoured.add(p.GROUP || p.NAME);
      }
      for (const key of hashColoured) console.log(`          hash colour: "${key}"`);
    }
  }
  // Partial build: keys used on the maps not being built are read from their files in data/borders.
  // A colour there that no longer matches colors.json means that map is stale: its year must be built too
  if (ONLY) {
    for (const { year } of all) {
      if (ONLY.has(year)) continue;
      const f = path.join(OUT_DIR, `world_${year}.json`);
      if (!fs.existsSync(f)) continue;
      const stale = new Set();
      for (const g of JSON.parse(fs.readFileSync(f, 'utf8')).objects.borders.geometries) {
        const p = g.properties || {};
        if (p.COLOR == null) continue;
        const key = p.GROUP || p.NAME;
        usedColors.add(key);
        // Only colours from colors.json: a COLOR set by a "set" rule of corrections.json
        // (source shapes, e.g. Dapenkeng on −5000) is not in colors.json and is not stale (С-19)
        if (key in colors && colors[key] !== p.COLOR) stale.add(key);
      }
      for (const key of stale) console.warn(`  ! stale map ${year}: colour of "${key}" in colors.json changed — build ${year} too`);
    }
  }
  for (const key of Object.keys(colors)) if (!usedColors.has(key)) console.warn(`  ! corrections/colors.json: "${key}" matches no zone`);
  return years;
}

// Maps reviewed only in part (reviewed.json → "regions"): the reviewed parts of the
// land (land of that year ∩ outline from corrections/regions/) → data/coast/reviewed_<year>.json.
// Only there empty land is hatched as "No data" (src/map.js).
async function buildReviewedAreas(regions, coasts, land) {
  const result = {};
  for (const [y, { shape, note }] of Object.entries(regions)) {
    const year = Number(y);
    if (ONLY && !ONLY.has(year)) continue;
    const landFile = path.join(PATCHED_DIR, `_land_${year}.geojson`);
    fs.mkdirSync(PATCHED_DIR, { recursive: true });
    fs.writeFileSync(landFile, JSON.stringify(coasts[year]?.geojson || land));
    const file = `coast/reviewed_${year}.json`;
    await mapshaper.runCommands([
      `-i "${landFile}" name=area`,
      `-clip "${path.join(REGIONS_DIR, shape + '.geojson')}"`,
      `-dissolve2`,
      `-o "${path.join(ROOT, 'data', file)}" format=topojson quantization=100000`,
    ].join(' '));
    fs.rmSync(landFile);
    result[year] = { file, note };
    console.log(`  reviewed part of ${year}: ${shape} → ${file}`);
  }
  return result;
}

function copyLand() {
  const src = path.join(ROOT, 'node_modules', 'world-atlas', 'land-50m.json');
  fs.copyFileSync(src, path.join(ROOT, 'data', 'land.json'));
}

ensureSource();
const land = await modernLand();
// reviewed.json: "years" — maps drawn from dated finds ("No data" hatching);
// "probability" — maps coloured where a species' presence is more likely than 50 % (map 1);
// "coastNotes" — key of a note in the panel "About this map" (translations/ui), e.g. "the coastline is today's";
// "draftNotes" — key of the "Draft: reviewed …" line in the same panel (map 5000 and later)
const reviewed = fs.existsSync(REVIEWED) ? JSON.parse(fs.readFileSync(REVIEWED, 'utf8')) : {};
const reviewedYears = reviewed.years || [];
const probabilityYears = reviewed.probability || [];
const coastNotes = reviewed.coastNotes || {};   // one key or a list of keys (one line each)
const draftNotes = reviewed.draftNotes || {};
const seaLevels = fs.existsSync(SEA_LEVELS) ? JSON.parse(fs.readFileSync(SEA_LEVELS, 'utf8')) : {};
const levels = seaLevels.levels || {};
let oldIndex = null;
if (ONLY) {
  // Partial build: every year asked for must be a map, and the previous index.json must exist
  const known = new Set(allMaps().map(x => x.year));
  const unknown = [...ONLY].filter(y => !known.has(y));
  if (unknown.length) { console.error(`YEARS: no such map: ${unknown.join(', ')}${HIST_FROM === null ? '' : ` (from ${HIST_FROM} on — historical maps: HISTORICAL=1)`}`); process.exit(1); }
  if (!fs.existsSync(INDEX)) { console.error('YEARS: no data/index.json from a previous build — run the full build'); process.exit(1); }
  oldIndex = JSON.parse(fs.readFileSync(INDEX, 'utf8'));
  if (HISTORICAL) console.log('Partial build (HISTORICAL): only historical maps');
  else console.log(`Partial build (YEARS): ${[...ONLY].sort((a, b) => a - b).join(', ')} — other maps and shared files kept`);
  // Coast files of the years being built are made anew (one no longer needed must not stay behind)
  if (fs.existsSync(COAST_DIR)) {
    for (const f of fs.readdirSync(COAST_DIR)) {
      const m = /^[a-z_]+_(-?\d+)\.json$/.exec(f);
      if (m && ONLY.has(Number(m[1]))) fs.rmSync(path.join(COAST_DIR, f));
    }
  }
} else {
  fs.rmSync(COAST_DIR, { recursive: true, force: true });
}
const coasts = await buildCoasts({ root: ROOT, levels, lakes: seaLevels.lakes, local: seaLevels.local, basins: seaLevels.basins, restore: seaLevels.restore, landGeoJson: land, outDir: COAST_DIR, only: ONLY });
const reviewedAreas = await buildReviewedAreas(reviewed.regions || {}, coasts, land);
const riversExt = await buildHydro({ root: ROOT, levels, basins: seaLevels.basins, outDataDir: path.join(ROOT, 'data'), coastDir: COAST_DIR, only: ONLY });
const years = await buildBorders(coasts, land, riversExt);
if (!ONLY) copyLand();
// Partial build: rows of other years — from the previous index.json
let allYears = ONLY ? [...oldIndex.years.filter(e => !ONLY.has(e.year)), ...years].sort((a, b) => a.year - b.year) : years;
if (HIST_FROM !== null) {
  if (!ONLY || HISTORICAL) allYears = mergeYears(allYears, buildPublished(path.join(ROOT, 'data'), oldIndex?.years));
  else if (!allYears.some(e => e.historical)) console.warn('  ! historical: publish.json names periods, but their maps are not built yet — HISTORICAL=1 or the full build');
}
const index = {
  generated: new Date().toISOString().slice(0, 10),
  source: 'historical-basemaps by A. Ourednik (GPL-3.0)',
  simplify: SIMPLIFY,
  ...(allYears.some(e => e.historical) ? { historicalTexts: TEXTS } : {}),
  years: allYears,
};
fs.writeFileSync(INDEX, JSON.stringify(index, null, 2) + '\n');
// Zone registry (corrections/zones.tsv, zone-maps.tsv) against corrections.json — warnings only
const registryWarnings = checkZones();
for (const line of registryWarnings) console.warn(`  ! registry ${line}`);
if (!registryWarnings.length) console.log('  registry: matches corrections.json');
// С-16, part 2: one registry key should keep one colour across neighbouring reviewed maps,
// unless the break is listed in corrections/colour-breaks.tsv (zone left/joined a group, recoloured by hand)
const registryColourWarnings = checkRegistryColors(ROOT);
for (const line of registryColourWarnings) console.warn(`  ! ${line}`);
if (!registryColourWarnings.length) console.log('  registry colour: matches on every reviewed map');
console.log(HISTORICAL ? `\nDone: historical maps -> data/borders/, index -> data/index.json` : ONLY
  ? `\nDone: ${years.length} of ${index.years.length} maps rebuilt (YEARS) -> data/borders/, index -> data/index.json`
  : `\nDone: ${years.length} maps -> data/borders/, index -> data/index.json`);
