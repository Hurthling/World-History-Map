// =============================================================================
// check-registry-colors.mjs — warns when one zone of the registry (zone-maps.tsv)
// has a different colour on two neighbouring reviewed maps (С-16, 29-30.11.2026).
//
// One registry key (zones.tsv/zone-maps.tsv) can stand on several maps in a row
// (a zone carried over, or renamed, from one map to the next). By rule 6-1 a zone
// that only changed name keeps its colour. This script finds every key that
// stands on two neighbouring reviewed maps (corrections/reviewed.json → "years")
// and whose colour (paletteIndex, by GROUP else NAME) differs between them —
// most often because a new or renamed zone's colour never made it into
// corrections/colors.json, so it is coloured by the hash of its name instead.
//
// Intentional breaks (a zone left or joined a colour group, or was recoloured
// by a script run) are listed in corrections/colour-breaks.tsv and are not
// reported here. A new break without a line there prints as a warning.
//
// Called by build-data.mjs after every year has been built. Returns an array of
// warning strings (one per mismatching pair), same shape as tools/check-colors.mjs.
// =============================================================================

import fs from 'node:fs';
import path from 'node:path';
import { paletteIndex } from '../src/colors.js';

function readTSV(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split('\n').slice(1).filter(Boolean).map(l => l.split('\t'));
}

// ROOT: project root. Returns string[] of warnings.
export function checkRegistryColors(ROOT) {
  const colors = JSON.parse(fs.readFileSync(path.join(ROOT, 'corrections', 'colors.json'), 'utf8')).colors || {};
  const rules = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 'corrections', 'corrections.json'), 'utf8')).map(r => [r.id, r]));
  const reviewed = JSON.parse(fs.readFileSync(path.join(ROOT, 'corrections', 'reviewed.json'), 'utf8'));
  const years = reviewed.years || [];
  const breaks = new Set(readTSV(path.join(ROOT, 'corrections', 'colour-breaks.tsv')).map(r => r[0]));

  const rows = readTSV(path.join(ROOT, 'corrections', 'zone-maps.tsv'));
  const byKey = new Map();
  for (const r of rows) {
    const [key, mapStr, id] = r;
    const y = Number(mapStr);
    if (!key || !years.includes(y)) continue;
    const rule = rules.get(id);
    const p = { ...(rule?.properties || {}) };
    if (!p.NAME) continue;
    const colourKey = p.GROUP || p.NAME;
    if (colors[colourKey] != null) p.COLOR = colors[colourKey];
    const idx = paletteIndex(p);
    if (idx == null) continue;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push({ y, idx, name: p.NAME, byHand: colors[colourKey] != null });
  }

  const out = [];
  for (const [key, list] of byKey) {
    if (breaks.has(key)) continue;
    list.sort((a, b) => a.y - b.y);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (a.y === b.y || a.idx === b.idx) continue;
      out.push(`registry colour: key "${key}" — ${a.y}: ${a.idx}${a.byHand ? '' : ' (hash)'}, ${b.y}: ${b.idx}${b.byHand ? '' : ' (hash)'} — "${b.name.slice(0, 70)}"`);
    }
  }
  return out;
}
