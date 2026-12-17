// =============================================================================
// coast.mjs — builds the land outline for maps where the sea level was
// different from today (ice age maps), e.g. Doggerland, Beringia, Sahul.
//
// How it works:
//   1. Reads a global elevation/depth grid: ETOPO1 at 10 arc-minutes (~18 km),
//      prepared by fatiando-data (GitHub, CC-BY 4.0; ETOPO1 is public domain).
//      Downloaded automatically into tools/.cache/etopo/ if missing.
//   2. Marks the world ocean: all cells below today's sea level that are
//      connected to the open Pacific (flood fill). Closed basins (Caspian, Dead
//      Sea) and seas that are cut off at this grid resolution (Black Sea,
//      Baltic) are NOT lowered — they stay as they are today.
//   3. Ocean cells shallower than the ancient sea level become land.
//      The outline is traced with d3.contours (smooth, interpolated).
//   4. The result is merged with today's detailed land outline (Natural Earth)
//      and saved as data/coast/land_<year>.json (TopoJSON, object "land").
//
// Sea levels per year: corrections/sea-levels.json
// Vanished lakes (e.g. glacial Lake Agassiz on map 8000, Lake Mega-Chad on maps 8000,
// 6000 and 5000): "lakes" in the same file, outlines in corrections/lakes/ — they are
// cut out of that year's land like the sea. A year with lakes but no sea level of its
// own keeps today's coastline (lakesOnlyLand below).
// The same list holds the sea on today's land (sea-*-<year>.geojson): where the sea stood
// higher than today — the Gulf of Bothnia and Hudson Bay (land uplift after the ice age)
// on maps 6000 and 5000, the head of the Persian Gulf on map 5000 (items 5000bc-14 …
// 5000bc-16). The grid can only lower the sea, so these outlines are made once by
// tools/sea-inland.py and erased from the land like lakes.
// Local sea levels ("local" in the same file, items 3-112 and 113 of map 10 000): the
// 10' grid makes some shallow seas too shallow (Bass Strait, Gulf of Carpentaria), so
// inside a given area (lon/lat polygon) a cell is water if it is deeper than the local
// level instead of the global one. Used to open Bass Strait and the Gulf on map 8000
// and to draw Lake Carpentaria on map 10 000.
// Closed seas with their own level ("basins" in the same file, items 3-186, 3-187 of
// map 8000 and 126, 127 of map 10 000): the Caspian and the Black Sea are not part of
// the world ocean on the grid, so the global sea level does not touch them. For each
// such sea we take today's sea (cells connected to "seed" that are deeper than "today")
// inside "area"; of it, cells deeper than the basin's "level" stay water and the rest
// becomes land (e.g. the dry northern Caspian). Other low cells inside the area that
// are not today's sea (Caspian lowland, Karagiye) are dry land as well.
// Today's outline of small islands ("restore" in the same file, item 6-465 of map 6000):
// the simplification of the coast can cut off a large part of a small island (Okinawa on
// map 6000: ≈ 460 km² left of ≈ 1310, the south was lost). Inside a given area (lon/lat
// polygon, drawn through the sea around the island) the simplified land is replaced by
// today's outline, as it is in Natural Earth. Nothing outside the area changes.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import * as d3 from 'd3';
import * as topojson from 'topojson-client';
import mapshaper from 'mapshaper';
import h5wasm from 'h5wasm/node';

const GRID_URL = 'https://github.com/fatiando-data/earth-topography-10arcmin/releases/download/v1/earth-topography-10arcmin.nc';

export async function loadGrid(cacheDir) {
  const file = path.join(cacheDir, 'earth-topography-10arcmin.nc');
  if (!fs.existsSync(file)) {
    console.log('Downloading elevation grid ...');
    fs.mkdirSync(cacheDir, { recursive: true });
    execFileSync('curl', ['-sSL', '-o', file, GRID_URL], { stdio: 'inherit' });
  }
  await h5wasm.ready;
  const f = new h5wasm.File(file, 'r');
  const raw = f.get('topography').value;          // rows: latitude -90 → 90
  const nyRaw = f.get('latitude').shape[0];       // 1081
  const nxRaw = f.get('longitude').shape[0];      // 2161 (−180 and +180 both present)
  f.close();
  const nx = nxRaw - 1;                           // drop duplicate +180 column
  const ny = nyRaw;
  const elev = new Float32Array(nx * ny);
  for (let y = 0; y < ny; y++) {
    for (let x = 0; x < nx; x++) elev[y * nx + x] = raw[y * nxRaw + x];
  }
  return { elev, nx, ny, step: 1 / 6 };
}

// Cells below 0 m connected to the open ocean (4-neighbour, wraps around in longitude)
export function oceanMask({ elev, nx, ny, step }) {
  const ocean = new Uint8Array(nx * ny);
  const seedX = Math.round((-150 + 180) / step);
  const seedY = Math.round((0 + 90) / step);
  const queue = new Int32Array(nx * ny);
  let head = 0, tail = 0;
  const seed = seedY * nx + seedX;
  ocean[seed] = 1; queue[tail++] = seed;
  while (head < tail) {
    const i = queue[head++];
    const x = i % nx, y = (i - x) / nx;
    const nbrs = [y * nx + ((x + 1) % nx), y * nx + ((x - 1 + nx) % nx)];
    if (y > 0) nbrs.push(i - nx);
    if (y < ny - 1) nbrs.push(i + nx);
    for (const j of nbrs) {
      if (!ocean[j] && elev[j] < 0) { ocean[j] = 1; queue[tail++] = j; }
    }
  }
  return ocean;
}

// Today's land (world-atlas) is "spherical": a few outlines cross the date line
// (Chukotka, Wrangel Island, Fiji, Antarctica) with an edge from +180° to −180°.
// d3 draws that correctly, but mapshaper works on a flat map and reads such an
// edge as a line across the whole world — merging then produced long straight
// bands of land (e.g. along 71°N and 16.5°S). Here such outlines are cut at the
// date line into flat pieces, so every tool sees the same land.
export async function flatLand(landGeoJson) {
  const keep = [], cut = [], holes = [];
  for (const f of landGeoJson.features) {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) {
      const crosses = poly.some(ring => ring.some((p, i) => i && Math.abs(p[0] - ring[i - 1][0]) > 180));
      if (!crosses) { keep.push(poly); continue; }
      // Holes of such an outline (the Caspian Sea inside Eurasia) were lost when the
      // outline was cut at the date line (items 3-89 / 112): keep them aside and cut
      // them out of the land again afterwards
      for (const ring of poly.slice(1)) {
        if (!ring.some((p, i) => i && Math.abs(p[0] - ring[i - 1][0]) > 180)) holes.push([ring]);
      }
      // Unwrap longitudes so that the outline is continuous (may go beyond ±180°)
      const unwrapped = poly.map((ring) => {
        let shift = 0;
        const out = ring.map((p, i) => {
          if (i) {
            const d = p[0] - ring[i - 1][0];
            if (d > 180) shift -= 360; else if (d < -180) shift += 360;
          }
          return [p[0] + shift, p[1]];
        });
        // An outline around a pole (Antarctica) does not close after unwrapping:
        // close it along the pole
        const [first, last] = [out[0], out[out.length - 1]];
        if (Math.abs(last[0] - first[0]) > 1) {
          const pole = out.reduce((s, p) => s + p[1], 0) < 0 ? -90 : 90;
          out.push([last[0], pole], [first[0], pole], first);
        }
        return out;
      });
      const minLon = Math.min(...unwrapped[0].map(p => p[0]));
      const k = minLon < -180 ? 360 : 0;
      cut.push(unwrapped.map(ring => ring.map(([x, y]) => [x + k, y])));
    }
  }
  const features = [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: keep } }];
  if (cut.length) {
    const input = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: cut } }] };
    for (const [bbox, shift] of [['-180,-90,180,90', 0], ['180,-90,540,90', -360]]) {
      const out = await mapshaper.applyCommands(
        `-i in.json -clip bbox=${bbox} ${shift ? `-affine shift=${shift},0` : ''} -o format=geojson geojson-type=FeatureCollection out.json`,
        { 'in.json': input },
      );
      const fc = JSON.parse(Buffer.from(out['out.json']).toString('utf8'));
      features.push(...fc.features.filter(f => f.geometry));
    }
  }
  if (holes.length) {
    const out = await mapshaper.applyCommands(
      '-i in.json -erase holes.json -o format=geojson geojson-type=FeatureCollection out.json',
      {
        'in.json': { type: 'FeatureCollection', features },
        'holes.json': { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: holes } }] },
      },
    );
    const fc = JSON.parse(Buffer.from(out['out.json']).toString('utf8'));
    return { type: 'FeatureCollection', features: fc.features.filter(f => f.geometry) };
  }
  return { type: 'FeatureCollection', features };
}

// Closed seas with their own level (see the header). Returns, for one year:
//   sea   — Int32Array of today's sea cells of all basins, with
//   shift — Float32Array: add it to the elevation of such a cell to compare it with
//           the global sea level (elev + shift < global level  <=>  elev < basin level)
//   dry   — Uint8Array: other low cells inside the basin areas (dry land)
export function basinCells(grid, ocean, basins, globalLevel) {
  const { elev, nx, ny, step } = grid;
  const shift = new Float32Array(elev.length);
  const isSea = new Uint8Array(elev.length);
  const dry = new Uint8Array(elev.length);
  const report = [];
  for (const b of basins || []) {
    const ring = b.area;
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
    const [x0, x1] = [Math.floor((Math.min(...xs) + 180) / step), Math.ceil((Math.max(...xs) + 180) / step)];
    const [y0, y1] = [Math.floor((Math.min(...ys) + 90) / step), Math.ceil((Math.max(...ys) + 90) / step)];
    const inside = (i) => {
      const x = i % nx, y = (i - x) / nx;
      return x >= x0 && x <= x1 && y >= y0 && y <= y1 && d3.polygonContains(ring, [-180 + x * step, -90 + y * step]);
    };
    // Today's sea: flood fill from the seed (4 neighbours) through cells deeper than "today"
    const seed = Math.round((b.seed[1] + 90) / step) * nx + Math.round((b.seed[0] + 180) / step);
    const queue = [seed];
    const seen = new Uint8Array(elev.length);
    seen[seed] = 1;
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h];
      const x = i % nx, y = (i - x) / nx;
      const nbrs = [y * nx + ((x + 1) % nx), y * nx + ((x - 1 + nx) % nx)];
      if (y > 0) nbrs.push(i - nx);
      if (y < ny - 1) nbrs.push(i + nx);
      for (const j of nbrs) {
        if (seen[j] || ocean[j] || !(elev[j] < b.today) || !inside(j)) continue;
        seen[j] = 1; queue.push(j);
      }
    }
    let water = 0;
    for (const i of queue) {
      isSea[i] = 1;
      shift[i] = globalLevel - b.level;
      if (elev[i] < b.level) water++;
    }
    // Other low cells of the area (not ocean, not today's sea): dry land
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * nx + x;
      if (!ocean[i] && !isSea[i] && elev[i] < 0 && inside(i)) dry[i] = 1;
    }
    report.push(`${b.name}: level ${b.level} m — ${queue.length} cells of today's sea, ${water} stay water`);
  }
  return { isSea, shift, dry, report };
}

// A year with vanished lakes but today's coastline (no entry in "levels", e.g. Lake
// Mega-Chad on map 5000, item 5000bc-5): today's land with the lakes cut out, no grid.
// Its level is null — the page then shows no sea level under the year.
async function lakesOnlyLand({ root, year, lakes, landGeoJson, outDir }) {
  const tmpModern = path.join(outDir, `_modern_${year}.geojson`);
  fs.writeFileSync(tmpModern, JSON.stringify(landGeoJson));
  const outFile = path.join(outDir, `land_${year}.json`);
  await mapshaper.runCommands([
    `-i "${tmpModern}" name=land`,
    ...lakes.map(name => `-erase "${path.join(root, 'corrections', 'lakes', name + '.geojson')}"`),
    `-explode`,
    `-o "${outFile}" format=topojson quantization=100000`,
  ].join(' '));
  fs.rmSync(tmpModern);
  const topo = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  const kb = Math.round(fs.statSync(outFile).size / 1024);
  console.log(`  coast ${year}: today's coast, vanished lakes ${lakes.join(', ')} → ${kb} KB`);
  return { file: `coast/land_${year}.json`, geojson: topojson.feature(topo, topo.objects.land), level: null };
}

// Today's land inside the "restore" areas of one year (see the header), written to a file;
// returns the file with the areas and the file with today's land in them
async function restorePieces({ year, areas, landGeoJson, outDir }) {
  const areaFile = path.join(outDir, `_restore_area_${year}.geojson`);
  const landFile = path.join(outDir, `_restore_land_${year}.geojson`);
  const asGeoJson = { type: 'FeatureCollection', features: areas.map(a => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [a.area] } })) };
  const out = await mapshaper.applyCommands(
    '-i in.json -clip area.json -explode -o format=geojson geojson-type=FeatureCollection out.json',
    { 'in.json': landGeoJson, 'area.json': asGeoJson },
  );
  const fc = JSON.parse(Buffer.from(out['out.json']).toString('utf8'));
  fc.features = fc.features.filter(f => f.geometry);
  if (!fc.features.length) throw new Error(`sea-levels.json, restore ${year}: no land of today inside the areas`);
  fs.writeFileSync(areaFile, JSON.stringify(asGeoJson));
  fs.writeFileSync(landFile, JSON.stringify(fc));
  for (const a of areas) console.log(`  coast ${year}: today's outline restored — ${a.name}`);
  return { areaFile, landFile };
}

// only — a Set of years for a partial build (YEARS in build-data.mjs, С-18); null = every year
export async function buildCoasts({ root, levels, lakes = {}, local = {}, basins = {}, restore = {}, landGeoJson, outDir, only = null }) {
  const wanted = (y) => !only || only.has(y);
  const years = Object.keys(levels).map(Number).filter(wanted);
  const lakeYears = Object.keys(lakes).map(Number).filter(y => wanted(y) && !(String(y) in levels) && lakes[y].length);
  if (!years.length && !lakeYears.length) return {};
  fs.mkdirSync(outDir, { recursive: true });
  const result = {};
  for (const year of lakeYears) {
    result[year] = await lakesOnlyLand({ root, year, lakes: lakes[year], landGeoJson, outDir });
  }
  if (!years.length) return result;
  const grid = await loadGrid(path.join(root, 'tools', '.cache', 'etopo'));
  const ocean = oceanMask(grid);

  for (const year of years) {
    const level = levels[String(year)];
    // Field: ocean cells keep their depth; land = +1; closed basins = very deep
    const field = new Float32Array(grid.elev.length);
    for (let i = 0; i < field.length; i++) {
      field[i] = ocean[i] ? grid.elev[i] : (grid.elev[i] >= 0 ? 1 : -10000);
    }
    // Local sea levels: shift the depth so that "deeper than the local level"
    // becomes "deeper than the global level" for the contour below
    for (const area of local[String(year)] || []) {
      const ring = area.area;
      const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]);
      const [x0, x1] = [Math.floor((Math.min(...xs) + 180) / grid.step), Math.ceil((Math.max(...xs) + 180) / grid.step)];
      const [y0, y1] = [Math.floor((Math.min(...ys) + 90) / grid.step), Math.ceil((Math.max(...ys) + 90) / grid.step)];
      let cells = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * grid.nx + x;
        if (!ocean[i] || !d3.polygonContains(ring, [-180 + x * grid.step, -90 + y * grid.step])) continue;
        field[i] = grid.elev[i] + (level - area.level);
        cells++;
      }
      console.log(`  coast ${year}: local sea level ${area.level} m — ${area.name} (${cells} cells)`);
    }
    // Closed seas with their own level (Caspian, Black Sea): shifted like local levels;
    // other low cells of their areas are dry land
    const bc = basinCells(grid, ocean, basins[String(year)], level);
    for (let i = 0; i < field.length; i++) {
      if (bc.isSea[i]) field[i] = grid.elev[i] + bc.shift[i];
      else if (bc.dry[i]) field[i] = 1;
    }
    for (const line of bc.report) console.log(`  coast ${year}: ${line}`);
    const [mp] = d3.contours().size([grid.nx, grid.ny]).thresholds([level])(field);
    // Grid pixel coordinates → longitude/latitude (pixel i is centred on node i)
    const toLonLat = ([x, y]) => [
      Math.max(-180, Math.min(180, -180 + (x - 0.5) * grid.step)),
      Math.max(-90, Math.min(90, -90 + (y - 0.5) * grid.step)),
    ];
    const ancient = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'MultiPolygon', coordinates: mp.coordinates.map(poly => poly.map(ring => ring.map(toLonLat))) },
    };

    const tmpAncient = path.join(outDir, `_ancient_${year}.geojson`);
    const tmpModern = path.join(outDir, `_modern.geojson`);
    fs.writeFileSync(tmpAncient, JSON.stringify({ type: 'FeatureCollection', features: [ancient] }));
    fs.writeFileSync(tmpModern, JSON.stringify(landGeoJson));
    const outFile = path.join(outDir, `land_${year}.json`);
    const restoreAreas = restore[String(year)] || [];
    const pieces = restoreAreas.length ? await restorePieces({ year, areas: restoreAreas, landGeoJson, outDir }) : null;
    await mapshaper.runCommands([
      `-i "${tmpModern}" "${tmpAncient}" combine-files`,
      `-merge-layers force name=land`,
      `-dissolve2`,
      ...(lakes[year] || []).filter(name => !name.startsWith('sea-')).map(name => `-erase "${path.join(root, 'corrections', 'lakes', name + '.geojson')}"`),
      // One feature per island: "keep-shapes" protects whole features only, so
      // without -explode small islands vanished during simplification
      `-explode`,
      `-simplify 30% keep-shapes`,
      // The sea on today's land (sea-*, tools/sea-inland.py) is already simplified: it is
      // erased after the simplification, so that the coast elsewhere stays as it was
      ...(lakes[year] || []).filter(name => name.startsWith('sea-')).map(name => `-erase "${path.join(root, 'corrections', 'lakes', name + '.geojson')}"`),
      // Small islands spoiled by the simplification: today's outline instead ("restore")
      ...(pieces ? [
        `-erase "${pieces.areaFile}"`,
        `-i "${pieces.landFile}" name=restored`,
        `-merge-layers target=land,restored force name=land`,
      ] : []),
      `-o "${outFile}" format=topojson quantization=100000`,
    ].join(' '));
    if (pieces) { fs.rmSync(pieces.areaFile); fs.rmSync(pieces.landFile); }
    // Also keep a GeoJSON copy for clipping culture zones during the build
    const topo = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    result[year] = { file: `coast/land_${year}.json`, geojson: topojson.feature(topo, topo.objects.land), level };
    fs.rmSync(tmpAncient); fs.rmSync(tmpModern);
    const kb = Math.round(fs.statSync(outFile).size / 1024);
    console.log(`  coast ${year}: sea level ${level} m → ${kb} KB`);
  }
  return result;
}
