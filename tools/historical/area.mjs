// =============================================================================
// area.mjs — area of a lon/lat polygon in km² on the WGS84 ellipsoid.
//
// Why not mapshaper's this.area: its formula changes when a point is added on a long
// slanted segment, so cutting a shape changed its area (found by Codex, 24.12.2026:
// 1001 km² became 908). Here every segment is a straight line in lon/lat, and the area
// under it is integrated exactly (authalic latitude, 8-point Gauss-Legendre), so the
// parts of a cut shape always sum to the whole.
// =============================================================================
const D = Math.PI / 180, A = 6378137, F = 1 / 298.257223563;
const E2 = F * (2 - F), E = Math.sqrt(E2);
const X = [0.1834346424956498, 0.525532409916329, 0.7966664774136267, 0.9602898564975363];
const W = [0.362683783378362, 0.3137066458778873, 0.2223810344533745, 0.1012285362903763];
const q = s => (1 - E2) * (s / (1 - E2 * s * s) + Math.atanh(E * s) / E);

export function ringKm2(ring) {           // signed
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
    if (x1 === x2) continue;
    const m = (y1 + y2) / 2 * D, h = (y2 - y1) / 2 * D;
    let s = 0;
    for (let k = 0; k < 4; k++) s += W[k] * (q(Math.sin(m + h * X[k])) + q(Math.sin(m - h * X[k])));
    sum += (x2 - x1) * D * s / 2;
  }
  return sum * A * A / 2 / 1e6;
}
export function areaKm2(g) {
  const polys = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.reduce((t, rings) => t + Math.abs(ringKm2(rings[0]))
    - rings.slice(1).reduce((s, r) => s + Math.abs(ringKm2(r)), 0), 0);
}
