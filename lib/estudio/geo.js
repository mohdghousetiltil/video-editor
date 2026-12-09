// Land outlines for map scenes: Natural Earth 1:50m land (public domain), already in assets/mapdoc/geo for Map Documentary.
// For a given view only the polygons that touch it are sent to the page, thinned so that no detail is smaller than about
// one pixel at 1080p. No network, no tiles. Longitudes beyond ±180 are not drawn (a route across the date line is shown unwrapped).
const fs = require("fs");
const path = require("path");
const engine = require("./engine");

const FILE = path.join(__dirname, "..", "..", "assets", "mapdoc", "geo", "ne_50m_land.geojson");
let polys = null;
function load() {
  if (polys) return polys;
  const j = JSON.parse(fs.readFileSync(FILE, "utf8")), out = [];
  for (const f of j.features) {
    const g = f.geometry, list = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    for (const rings of list) {
      const xs = rings[0].map((p) => p[0]), ys = rings[0].map((p) => p[1]);
      out.push({ rings, lon0: Math.min(...xs), lon1: Math.max(...xs), lat0: Math.min(...ys), lat1: Math.max(...ys) });
    }
  }
  return (polys = out);
}
// Douglas-Peucker on [lon,lat] (iterative, so a long coastline cannot overflow the stack)
function simplify(pts, tol) {
  if (pts.length < 8) return pts;
  const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]]; keep[0] = keep[pts.length - 1] = 1;
  while (stack.length) {
    const [a, b] = stack.pop(); let far = -1, dmax = tol;
    const [x1, y1] = pts[a], dx = pts[b][0] - x1, dy = pts[b][1] - y1, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const t = L ? Math.max(0, Math.min(1, ((pts[i][0] - x1) * dx + (pts[i][1] - y1) * dy) / L)) : 0, ex = x1 + t * dx - pts[i][0], ey = y1 + t * dy - pts[i][1], d = Math.sqrt(ex * ex + ey * ey);
      if (d > dmax) { dmax = d; far = i; }
    }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const r2 = (v) => Math.round(v * 100) / 100;
// polygons (each a list of rings of [lon,lat]) for the picture of a map scene
function forScene(data, aspect) {
  const L = engine.layoutOf(aspect), v = engine.mapView(data.places, L), b = v.bounds;
  const pxDeg = (L.W + 80) / Math.max(0.01, b.lon1 - b.lon0), tol = 0.8 / pxDeg;
  const out = [];
  for (const p of load()) {
    if (p.lon1 < b.lon0 || p.lon0 > b.lon1 || p.lat1 < b.lat0 || p.lat0 > b.lat1) continue;
    if ((p.lon1 - p.lon0) < tol * 2 && (p.lat1 - p.lat0) < tol * 2) continue; // smaller than ~2 px
    const rings = p.rings.map((r) => simplify(r, tol).map(([x, y]) => [r2(x), r2(y)])).filter((r, i) => r.length >= 3 && (i === 0 || true));
    if (rings.length) out.push(rings);
  }
  return out;
}
module.exports = { forScene, simplify, load };
