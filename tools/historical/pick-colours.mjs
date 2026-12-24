// =============================================================================
// pick-colours.mjs — one colour per supreme power, different from its neighbours on every map.
// A power that already has a colour (corrections/historical/colors.json) keeps it; a new one takes
// the least used colour that no neighbour has. The build shows new colours in the preview at once;
// they enter colors.json only together with the package (apply-package.mjs).
// =============================================================================
import * as topojson from 'topojson-client';
import { obj } from './geometry.mjs';
const N = 18, ALL = 24;              // picked from the first 18; 18 … 23 can be given by hand only (src/colors.js)

// maps: TopoJSON maps whose shapes have the property POWER. Returns { colours, added, clashes }
export function pickColours(maps, known) {
  const colours = { ...known }, near = new Map(), add = (a, b) => (near.get(a) || near.set(a, new Set()).get(a)).add(b);
  for (const t of maps) {
    const g = obj(t).geometries;
    topojson.neighbors(g).forEach((ns, i) => {
      const a = g[i].properties.POWER; if (!a) return;
      near.get(a) || near.set(a, new Set());
      for (const n of ns) { const b = g[n].properties.POWER; if (b && b !== a) { add(a, b); add(b, a); } }
    });
  }
  const use = Array(ALL).fill(0); for (const c of Object.values(colours)) use[c]++;
  const added = [...near.keys()].filter(p => !(p in colours)).sort((a, b) => near.get(b).size - near.get(a).size || (a < b ? -1 : 1));
  for (const p of added) {
    const bad = new Set([...near.get(p)].map(q => colours[q]));
    const best = use.slice(0, N).map((u, c) => [bad.has(c) ? 1 : 0, u, c]).sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2])[0][2];
    colours[p] = best; use[best]++;
  }
  const clashes = [];
  for (const [p, ns] of near) for (const q of ns) if (p < q && colours[p] === colours[q]) clashes.push([p, q]);
  return { colours, added, clashes };
}
