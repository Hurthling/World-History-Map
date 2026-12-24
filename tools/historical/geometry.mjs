// =============================================================================
// geometry.mjs — cuts Natural Earth units by all outlines of the registers into parcels.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import mapshaper from 'mapshaper';
import * as topojson from 'topojson-client';
import { areaKm2 } from './area.mjs';

const json = s => JSON.parse(typeof s === 'string' ? s : Buffer.from(s).toString('utf8'));
export const obj = topo => topo.objects[Object.keys(topo.objects)[0]];

// baseText: GeoJSON or TopoJSON of the base map, baseField: its property with the unit / holder;
// shapes: [{ id, geojson }]. Returns { topo (full precision), parcels, overlaps }
export async function cutParcels(baseText, baseField, shapes) {
  const input = { 'base.json': baseText };
  const cuts = shapes.flatMap(({ id, geojson }) =>
    (geojson.type === 'FeatureCollection' ? geojson.features : [geojson.type === 'Feature' ? geojson : { type: 'Feature', geometry: geojson }])
      .map(f => ({ type: 'Feature', properties: { sid: id }, geometry: f.geometry })));
  if (cuts.length) input['cuts.json'] = JSON.stringify({ type: 'FeatureCollection', features: cuts });
  const cmd = `-i base.json ${cuts.length ? 'cuts.json ' : ''}combine-files snap `
    + `-each "unit=this.properties.${baseField}||null; sid=this.properties.sid||null" target=* -filter-fields unit,sid target=* `
    + (cuts.length ? '-merge-layers force target=* name=all ' : '')
    + `-mosaic calc="u=collect(unit),s=collect(sid)" `
    + `-each "units=(u||[]).filter(Boolean).join('|');sids=(s||[]).filter(Boolean).join('|')" -filter "units!=''" -filter-fields units,sids `
    + `-o format=topojson no-quantization out.json`;
  const topo = json((await mapshaper.applyCommands(cmd, input))['out.json']);
  const overlaps = new Map(), parcels = obj(topo).geometries.map((g, i) => {
    const us = [...new Set(g.properties.units.split('|'))];
    const km2 = areaKm2(topojson.feature(topo, g).geometry);
    if (us.length > 1) overlaps.set(us.join(' + '), (overlaps.get(us.join(' + ')) || 0) + km2);
    return { id: i, km2, unit: us[0], shapes: g.properties.sids ? [...new Set(g.properties.sids.split('|'))] : [] };
  });
  return { topo, parcels, overlaps };
}
export async function simplify(topo, share) {
  return json((await mapshaper.applyCommands(`-i p.json -simplify ${share} keep-shapes -o format=topojson no-quantization out.json`, { 'p.json': topo }))['out.json']);
}
// Joins parcels with the same key; props(key) -> properties of the shape on the site; key null = left out
export async function joinParcels(topo, keyOf, props, layer = 'borders', full = false) {
  const t = { ...topo, objects: { p: { ...obj(topo), geometries: obj(topo).geometries.map((g, i) => ({ ...g, properties: { k: keyOf(i) } })) } } };
  const r = json((await mapshaper.applyCommands(`-i p.json -filter "k!==null" -dissolve k -rename-layers ${layer} -o format=topojson ${full ? 'no-quantization' : 'quantization=100000'} out.json`, { 'p.json': t }))['out.json']);
  for (const g of obj(r).geometries) g.properties = props(g.properties.k);
  return r;
}
export function readShapes(dirs, ids) {
  return ids.map(id => {
    const f = dirs.filter(Boolean).map(d => path.join(d, 'shapes', id + '.geojson')).reverse().find(x => fs.existsSync(x));
    if (!f) throw new Error(`нет файла контура shapes/${id}.geojson`);
    return { id, geojson: JSON.parse(fs.readFileSync(f, 'utf8')) };
  });
}
