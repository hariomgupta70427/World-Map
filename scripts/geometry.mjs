/** Planar lon/lat geometry and topology helpers for the data build. No ring is expected to wrap ±180. */
import { topology } from 'topojson-server';
import { feature, quantize } from 'topojson-client';
import { presimplify } from 'topojson-simplify';

export const RAD = Math.PI / 180;
const KM2_PER_DEG2 = 12364;

export const polygonsOf = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.coordinates);

export function ringBox(ring) {
  let w = 180, s = 90, e = -180, n = -90;
  for (const [x, y] of ring) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  return [w, s, e, n];
}

/** Signed planar area in square degrees. */
export function ringArea(ring) {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] - ring[i][0]) * (ring[j][1] + ring[i][1]);
  return a / 2;
}

/** Approximate km², good enough to rank and filter polygons. */
export function polygonKm2(poly) {
  const [, s, , n] = ringBox(poly[0]);
  return Math.abs(ringArea(poly[0])) * Math.cos(((s + n) / 2) * RAD) * KM2_PER_DEG2;
}

export function inRings(rings, x, y) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

/** Fast repeated point lookup over many features. */
export function locator(items, geometryOf = (f) => f.geometry) {
  const polys = [];
  for (const item of items) for (const p of polygonsOf(geometryOf(item))) polys.push({ item, p, b: ringBox(p[0]) });
  return (x, y) => {
    for (const { item, p, b } of polys) {
      if (x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3] && inRings(p, x, y)) return item;
    }
    return null;
  };
}

export function largestPolygon(geometry) {
  let best = null;
  let area = -1;
  for (const p of polygonsOf(geometry)) {
    const a = polygonKm2(p);
    if (a > area) [best, area] = [p, a];
  }
  return best;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(ax + t * dx - px, ay + t * dy - py);
}

/** Pole of inaccessibility: the point inside the largest polygon furthest from its edge. */
export function labelPoint(geometry) {
  const poly = largestPolygon(geometry);
  const [w, s, e, n] = ringBox(poly[0]);
  const k = Math.cos(((s + n) / 2) * RAD) || 1e-6;
  const rings = poly.map((r) => r.map(([x, y]) => [x * k, y]));
  const signed = (x, y) => {
    let d = Infinity;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) d = Math.min(d, segDist(x, y, r[j][0], r[j][1], r[i][0], r[i][1]));
    return inRings(rings, x, y) ? d : -d;
  };
  const width = (e - w) * k, height = n - s;
  const size = Math.min(width, height) || Math.max(width, height) || 1e-4;
  const precision = Math.max(size / 100, 1e-5);
  const cell = (x, y, h) => {
    const d = signed(x, y);
    return { x, y, h, d, max: d + h * Math.SQRT2 };
  };
  const queue = [];
  for (let x = w * k; x < e * k; x += size) for (let y = s; y < n; y += size) queue.push(cell(x + size / 2, y + size / 2, size / 2));
  let best = cell(((w + e) / 2) * k, (s + n) / 2, 0);
  queue.sort((a, b) => a.max - b.max);
  let guard = 4000;
  while (queue.length && guard--) {
    const c = queue.pop();
    if (c.d > best.d) best = c;
    if (c.max - best.d <= precision) continue;
    const h = c.h / 2;
    for (const [dx, dy] of [[-h, -h], [h, -h], [-h, h], [h, h]]) {
      const child = cell(c.x + dx, c.y + dy, h);
      let lo = 0, hi = queue.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (queue[mid].max < child.max) lo = mid + 1;
        else hi = mid;
      }
      queue.splice(lo, 0, child);
    }
  }
  let x = best.x / k, y = best.y;
  if (best.d <= 0 || !inRings(poly, +x.toFixed(4), +y.toFixed(4))) {
    // Slivers: fall back to the middle of the widest horizontal span.
    let span = 0;
    for (let i = 1; i < 24; i++) {
      const yy = s + (height * i) / 24;
      const xs = [];
      for (const r of poly) {
        for (let a = 0, b = r.length - 1; a < r.length; b = a++) {
          if (r[a][1] > yy !== r[b][1] > yy) xs.push(((r[b][0] - r[a][0]) * (yy - r[a][1])) / (r[b][1] - r[a][1]) + r[a][0]);
        }
      }
      xs.sort((a, b) => a - b);
      for (let c = 0; c + 1 < xs.length; c += 2) if (xs[c + 1] - xs[c] > span) [span, x, y] = [xs[c + 1] - xs[c], (xs[c] + xs[c + 1]) / 2, yy];
    }
  }
  const digits = inRings(poly, +x.toFixed(4), +y.toFixed(4)) ? 4 : 6;
  return [+x.toFixed(digits), +y.toFixed(digits)];
}

/* ---------------------------------------------------------------- framing */

/**
 * [w, s, e, n] of the main landmass. Starts at the largest polygon and grows to nearby or comparably
 * large parts, measuring across the antimeridian, so east may exceed 180.
 */
export function mainBounds(geometry) {
  const parts = polygonsOf(geometry).map((p) => ({ box: ringBox(p[0]), area: polygonKm2(p) })).sort((a, b) => b.area - a.area);
  const total = parts.reduce((t, p) => t + p.area, 0);
  const archipelago = parts[0].area < 2000 && total < 40000;
  const main = parts[0];
  let [w, s, e, n] = main.box;
  const size = Math.max((e - w) * Math.cos(((s + n) / 2) * RAD), n - s);
  const reach = Math.min(5, Math.max(2.5, size * 0.25));
  const pending = new Set(parts.slice(1));
  for (let grew = true; grew; ) {
    grew = false;
    for (const part of pending) {
      let [pw, ps, pe, pn] = part.box;
      const shift = Math.round(((w + e) / 2 - (pw + pe) / 2) / 360) * 360;
      pw += shift;
      pe += shift;
      const k = Math.cos(((ps + pn) / 2) * RAD);
      const gap = Math.hypot(Math.max(0, pw - e, w - pe) * k, Math.max(0, ps - n, s - pn));
      const near = gap <= reach && part.area >= main.area * 0.002;
      const peer = part.area >= main.area * 0.3 && gap <= 25;
      if (archipelago || near || peer) {
        [w, s, e, n] = [Math.min(w, pw), Math.min(s, ps), Math.max(e, pe), Math.max(n, pn)];
        pending.delete(part);
        grew = true;
      }
    }
  }
  if (e - w >= 359) [w, e] = [-180, 180];
  if (w < -180) [w, e] = [w + 360, e + 360];
  if (w >= 180) [w, e] = [w - 360, e - 360];
  return [w, s, e, n].map((v) => +v.toFixed(3));
}

/* ---------------------------------------------------------------- simplification */

/** Drop polygons too small to matter; a country or region always keeps its largest ones. */
export function dropSpecks(geometry, { minKm2, keep }) {
  const parts = polygonsOf(geometry).map((p) => ({ p, a: polygonKm2(p) })).sort((a, b) => b.a - a.a);
  const limit = Math.min(minKm2, (parts[0]?.a ?? 0) * 0.02);
  return { type: 'MultiPolygon', coordinates: parts.filter((x, i) => i < keep || x.a >= limit).map((x) => x.p) };
}

const decodedRings = (topo, name) =>
  feature(topo, topo.objects[name]).features.map((f) => polygonsOf(f.geometry));

/** Arc indices taking part in a ring that crosses itself. */
function crossingArcs(topo, name) {
  const { scale: [kx, ky], translate: [tx, ty] } = topo.transform;
  const arcs = topo.arcs.map((arc) => {
    let x = 0, y = 0;
    return arc.map(([dx, dy]) => [(x += dx) * kx + tx, (y += dy) * ky + ty]);
  });
  const bad = new Set();
  const orient = (ax, ay, bx, by, cx, cy) => Math.sign((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const checkRing = (ring) => {
    const segs = [];
    for (const index of ring) {
      const i = index < 0 ? ~index : index;
      const points = index < 0 ? [...arcs[i]].reverse() : arcs[i];
      for (let p = 1; p < points.length; p++) segs.push([points[p - 1], points[p], i, segs.length]);
    }
    const count = segs.length;
    segs.sort((a, b) => Math.min(a[0][0], a[1][0]) - Math.min(b[0][0], b[1][0]));
    for (let i = 0; i < count; i++) {
      const [a, b, ai, ao] = segs[i];
      const maxX = Math.max(a[0], b[0]);
      for (let j = i + 1; j < count; j++) {
        const [c, d, ci, co] = segs[j];
        if (Math.min(c[0], d[0]) > maxX) break;
        const apart = Math.abs(ao - co);
        if (apart <= 1 || apart === count - 1) continue;
        if (
          orient(a[0], a[1], b[0], b[1], c[0], c[1]) * orient(a[0], a[1], b[0], b[1], d[0], d[1]) < 0 &&
          orient(c[0], c[1], d[0], d[1], a[0], a[1]) * orient(c[0], c[1], d[0], d[1], b[0], b[1]) < 0
        ) bad.add(ai).add(ci);
      }
    }
  };
  for (const g of topo.objects[name].geometries) {
    const polys = g.type === 'Polygon' ? [g.arcs] : g.arcs ?? [];
    for (const poly of polys) for (const ring of poly) checkRing(ring);
  }
  return bad;
}

/** Remove rings that collapsed, then arcs nothing points at. */
function prune(topo, name) {
  const decoded = decodedRings(topo, name);
  const usable = (ring) => ring.length >= 4 && Math.abs(ringArea(ring)) > 1e-9;
  topo.objects[name].geometries.forEach((g, i) => {
    const polys = g.type === 'Polygon' ? [g.arcs] : g.arcs;
    const kept = [];
    polys.forEach((poly, p) => {
      if (!usable(decoded[i][p][0])) return;
      kept.push(poly.filter((_, r) => r === 0 || usable(decoded[i][p][r])));
    });
    if (!kept.length) throw new Error(`geometry collapsed: ${g.properties.id}`);
    g.type = kept.length === 1 ? 'Polygon' : 'MultiPolygon';
    g.arcs = kept.length === 1 ? kept[0] : kept;
  });
  const used = new Map();
  const arcs = [];
  const remap = (index) => {
    const i = index < 0 ? ~index : index;
    if (!used.has(i)) used.set(i, arcs.push(topo.arcs[i]) - 1);
    return index < 0 ? ~used.get(i) : used.get(i);
  };
  const walk = (a) => a.map((v) => (Array.isArray(v) ? walk(v) : remap(v)));
  for (const g of topo.objects[name].geometries) g.arcs = walk(g.arcs);
  topo.arcs = arcs;
}

/**
 * Build a simplified, quantised topology whose JSON is at most `maxBytes`.
 * Small arcs (islands, enclaves) get a proportionally finer tolerance so they stay recognisable.
 */
export function buildTopology(features, name, { maxBytes, threshold, quantum = 1e6, detail = () => 1 }) {
  const raw = topology({ [name]: { type: 'FeatureCollection', features } }, 1e7);
  const weighted = presimplify(raw, ([a, b, c]) =>
    (Math.abs((a[0] - c[0]) * (b[1] - a[1]) - (a[0] - b[0]) * (c[1] - a[1])) / 2) * Math.max(0.2, Math.cos(b[1] * RAD)));

  const scale = new Array(weighted.arcs.length).fill(Infinity);
  for (const g of weighted.objects[name].geometries) {
    const s = detail(g.properties);
    const walk = (a) => a.forEach((v) => (Array.isArray(v) ? walk(v) : (scale[v < 0 ? ~v : v] = Math.min(scale[v < 0 ? ~v : v], s))));
    walk(g.arcs);
  }
  const own = weighted.arcs.map((arc) => {
    const [w, s, e, n] = ringBox(arc);
    const extent = Math.max((e - w) * Math.cos(((s + n) / 2) * RAD), n - s);
    return (extent / 28) ** 2;
  });

  let t = threshold;
  for (let round = 0; ; round++) {
    const factor = new Array(weighted.arcs.length).fill(1);
    let out;
    for (let repair = 0; ; repair++) {
      const arcs = weighted.arcs.map((arc, i) => {
        const limit = Math.min(t * (scale[i] === Infinity ? 1 : scale[i]), own[i]) * factor[i];
        // Every arc keeps its three most significant interior points so no ring can vanish.
        const floor = arc.slice(1, -1).map((p) => p[2]).sort((a, b) => b - a)[2] ?? 0;
        const bound = Math.min(limit, floor);
        return arc
          .filter((p, j) => j === 0 || j === arc.length - 1 || p[2] >= bound || (p[1] < -89.99))
          .map((p) => [p[0], p[1]]);
      });
      out = quantize({ type: 'Topology', bbox: weighted.bbox, objects: structuredClone(weighted.objects), arcs }, quantum);
      const bad = crossingArcs(out, name);
      if (!bad.size || repair === 6) break;
      for (const i of bad) factor[i] /= 6;
    }
    prune(out, name);
    const bytes = Buffer.byteLength(JSON.stringify(out));
    if (bytes <= maxBytes || round === 14) return out;
    t *= Math.max(1.35, (bytes / maxBytes) ** 1.5);
  }
}

/** Set lon/lat label anchors from the final, decoded geometry. */
export function addLabels(topo, name) {
  feature(topo, topo.objects[name]).features.forEach((f, i) => {
    const [lon, lat] = labelPoint(f.geometry);
    Object.assign(topo.objects[name].geometries[i].properties, { lon, lat });
  });
}
