// =============================================================================
// zone-cache.mjs — remembers finished zones between builds (С-19, 07.12.2026).
//
// Why: on a map like −5000 there are ≈ 420 zones, and each one is cut to the land
// of that year by a separate mapshaper call with the whole world's land — ≈ 30 of
// the ≈ 40 seconds of that map. Almost all zones are the same as in the previous
// build, so the result is remembered and reused.
//
// What is remembered: the finished zone of one "add" rule (pieces merged, cut to
// the land, simplified) — exactly what tools/corrections.mjs → buildZones makes.
// Key: SHA-1 of the mapshaper version, the land of that year, the rule's clipToLand
// and simplify, and the text of the outline file. Change any of them — the zone is
// made anew. The result is byte for byte the same as without the cache (checked
// 07.12.2026 on the maps −10 000 … −5000).
//
// Where: tools/.cache/zone-clips/<year>.json — one file per map, { key: zone }.
// Not in git and not on the site (tools/.cache/ is in .gitignore), like the source cache.
// After a finished map, only the zones used by it are kept (the file does not grow);
// a build stopped half-way keeps everything (nothing is lost).
// Switch off: NO_ZONE_CACHE=1 (tools/build-local.sh --no-cache) — to check the cache.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MAPSHAPER_VERSION = require('mapshaper/package.json').version;

export function sha1(text) {
  return crypto.createHash('sha1').update(text).digest('hex');
}

// One map's cache. `disabled` — get() always misses, nothing is written.
export function openZoneCache(dir, year, disabled = false) {
  const file = path.join(dir, `${year}.json`);
  let old = {};
  if (!disabled && fs.existsSync(file)) {
    try { old = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { old = {}; }
  }
  const used = {};
  let added = 0;
  const stats = { hits: 0, made: 0 };
  return {
    stats,
    key(parts) { return sha1([MAPSHAPER_VERSION, ...parts].join('\n')); },
    get(k) {
      if (disabled || !(k in old)) return null;
      stats.hits++;
      used[k] = old[k];
      // A copy: the caller may change the zone it gets
      return JSON.parse(JSON.stringify(old[k]));
    },
    set(k, zone) {
      stats.made++;
      if (disabled) return;
      used[k] = JSON.parse(JSON.stringify(zone));
      added++;
    },
    // complete = true: the map is finished — keep only the zones it used.
    // complete = false (stopped half-way): keep the old zones too.
    save(complete) {
      if (disabled) return;
      const keepOld = !complete;
      const dropped = complete ? Object.keys(old).filter(k => !(k in used)).length : 0;
      if (!added && !dropped) return;
      const out = keepOld ? { ...old, ...used } : used;
      fs.mkdirSync(dir, { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(out));
      fs.renameSync(tmp, file);
      added = 0;
    },
  };
}
