import { feature, mesh } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { MultiPolygon, Polygon } from 'geojson';
import { wrapLon } from './math';

type Ring = number[][];
type Poly = Ring[];

export interface Shape<P = Record<string, unknown>> {
  /** 1-based; 0 means "no shape" in the id textures. */
  index: number;
  props: P;
  polys: Poly[];
  /** Per-polygon [w, s, e, n] for fast rejection. */
  boxes: [number, number, number, number][];
}

function ringBox(ring: Ring): [number, number, number, number] {
  let w = 180;
  let s = 90;
  let e = -180;
  let n = -90;
  for (const [x, y] of ring) {
    if (x < w) w = x;
    if (x > e) e = x;
    if (y < s) s = y;
    if (y > n) n = y;
  }
  return [w, s, e, n];
}

export function shapesFromTopology<P>(topology: Topology, object: string): Shape<P>[] {
  const collection = feature(topology, topology.objects[object] as GeometryCollection);
  const features = 'features' in collection ? collection.features : [collection];
  return features.map((f, i) => {
    const g = f.geometry as Polygon | MultiPolygon | null;
    const polys: Poly[] = !g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
    return { index: i + 1, props: f.properties as P, polys, boxes: polys.map((p) => ringBox(p[0])) };
  });
}

/** Even-odd test across all rings of a polygon, in plain lon/lat (rings never cross ±180). */
function inPoly(poly: Poly, x: number, y: number) {
  let inside = false;
  for (const ring of poly) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const yi = ring[i][1];
      const yj = ring[j][1];
      if (yi > y !== yj > y && x < ((ring[j][0] - ring[i][0]) * (y - yi)) / (yj - yi) + ring[i][0]) {
        inside = !inside;
      }
    }
  }
  return inside;
}

export function shapeAt<P>(shapes: Shape<P>[], lon: number, lat: number): Shape<P> | null {
  for (const shape of shapes) {
    for (let i = 0; i < shape.polys.length; i++) {
      const b = shape.boxes[i];
      if (lon < b[0] || lon > b[2] || lat < b[1] || lat > b[3]) continue;
      if (inPoly(shape.polys[i], lon, lat)) return shape;
    }
  }
  return null;
}

/** [west, south, width, height] in degrees; west + width may exceed 180. */
export type GeoBox = [number, number, number, number];

export const WORLD_BOX: GeoBox = [-180, -90, 360, 180];

/** Smallest box holding every polygon, choosing the longitude cut in the widest empty gap. */
export function boundsOf(shapes: Shape<unknown>[]): GeoBox {
  const spans: [number, number][] = [];
  let s = 90;
  let n = -90;
  for (const shape of shapes) {
    for (const b of shape.boxes) {
      spans.push([b[0], b[2]]);
      s = Math.min(s, b[1]);
      n = Math.max(n, b[3]);
    }
  }
  if (!spans.length) return WORLD_BOX;
  spans.sort((a, b) => a[0] - b[0]);
  let reach = spans[0][1];
  let gap = 0;
  let west = spans[0][0];
  let east = spans[0][1];
  for (const [a, b] of spans) {
    if (a - reach > gap) {
      gap = a - reach;
      west = a;
      east = reach;
    }
    reach = Math.max(reach, b);
  }
  const outer = 360 - (reach - spans[0][0]);
  if (outer >= gap) {
    west = spans[0][0];
    east = reach;
  }
  const width = west <= east ? east - west : east + 360 - west;
  return [west, s, Math.max(width, 0.05), Math.max(n - s, 0.05)];
}

/**
 * Paint shape indices into an RG byte grid (row 0 = south) with a hard-edged scanline fill.
 * Canvas 2D would anti-alias and blend neighbouring ids into wrong ones.
 */
export function rasterize(shapes: Shape<{ lon: number; lat: number }>[], width: number, height: number, box: GeoBox) {
  const data = new Uint8Array(width * height * 2);
  // One 16-bit write per texel: low byte is R, high byte is G on every WebGL platform.
  const texels = new Uint16Array(data.buffer);
  const [west, south, spanX, spanY] = box;
  const whole = spanX >= 360;
  const toX = (lon: number) => {
    let d = lon - west;
    if (!whole && d < -1e-6) d += 360;
    return (d / spanX) * width;
  };
  const toY = (lat: number) => ((lat - south) / spanY) * height;

  const rows: number[][] = [];
  for (const shape of shapes) {
    for (let p = 0; p < shape.polys.length; p++) {
      const first = Math.max(0, Math.floor(toY(shape.boxes[p][1])) - 1);
      const last = Math.min(height - 1, Math.ceil(toY(shape.boxes[p][3])) + 1);
      if (last < first) continue;
      for (let i = 0; i <= last - first; i++) (rows[i] ??= []).length = 0;

      // Each edge drops one crossing into every row it spans, so cost follows the outline, not the area.
      for (const ring of shape.polys[p]) {
        let px = toX(ring[ring.length - 1][0]);
        let py = toY(ring[ring.length - 1][1]);
        for (const [lon, lat] of ring) {
          const x = toX(lon);
          const y = toY(lat);
          if (y !== py) {
            const from = Math.max(first, Math.ceil(Math.min(y, py) - 0.5));
            const to = Math.min(last, Math.ceil(Math.max(y, py) - 0.5) - 1);
            const slope = (px - x) / (py - y);
            for (let row = from; row <= to; row++) rows[row - first].push(x + (row + 0.5 - y) * slope);
          }
          px = x;
          py = y;
        }
      }

      for (let row = first; row <= last; row++) {
        const crossings = rows[row - first];
        if (crossings.length > 2) crossings.sort((a, b) => a - b);
        else if (crossings.length === 2 && crossings[0] > crossings[1]) crossings.reverse();
        const offset = row * width;
        for (let c = 0; c + 1 < crossings.length; c += 2) {
          const from = Math.max(0, Math.round(crossings[c]));
          const to = Math.min(width, Math.round(crossings[c + 1]));
          if (to > from) texels.fill(shape.index, offset + from, offset + to);
        }
      }
    }
  }
  // Territories smaller than a texel still need one so they can be seen and highlighted.
  for (const shape of shapes) {
    const x = clampInt(Math.floor(toX(shape.props.lon)), width);
    const y = clampInt(Math.floor(toY(shape.props.lat)), height);
    if (texels[y * width + x] === 0) texels[y * width + x] = shape.index;
  }
  return data;
}

const clampInt = (v: number, size: number) => Math.max(0, Math.min(size - 1, v));

/** Ramer-Douglas-Peucker: drop points that sit within `tolerance` degrees of the line they're on. */
export function simplify(line: number[][], tolerance: number) {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = line[a];
    const dx = line[b][0] - ax;
    const dy = line[b][1] - ay;
    const length = dx * dx + dy * dy;
    let worst = 0;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const [x, y] = line[i];
      const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
      const d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (worst > tolerance * tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

/** Append [aLon, aLat, bLon, bLat] quadruples, splitting long edges so they hug the sphere. */
function pushLine(out: number[], line: number[][], maxStep = 1.5) {
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    // Edges along the antimeridian or the poles are cuts made by the data, not borders.
    if ((Math.abs(ax) > 179.99 && Math.abs(bx) > 179.99) || (ay < -89.9 && by < -89.9)) continue;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / maxStep));
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      out.push(ax + (bx - ax) * t0, ay + (by - ay) * t0, ax + (bx - ax) * t1, ay + (by - ay) * t1);
    }
  }
}

/** Unique borders as segments. A `tolerance` gives a lighter version for viewing from far away. */
export function meshSegments(topology: Topology, object: string, tolerance = 0) {
  const lines = mesh(topology, topology.objects[object] as GeometryCollection);
  const out: number[] = [];
  for (const line of lines.coordinates as number[][][]) {
    if (!tolerance) {
      pushLine(out, line);
      continue;
    }
    // Islets smaller than the tolerance would be invisible specks from this distance.
    const [w, s, e, n] = ringBox(line);
    if (e - w < tolerance * 4 && n - s < tolerance * 4) continue;
    pushLine(out, simplify(line, tolerance), 3);
  }
  return new Float32Array(out);
}

export function shapeSegments(shape: Shape<unknown>) {
  const out: number[] = [];
  for (const poly of shape.polys) for (const ring of poly) pushLine(out, ring);
  return new Float32Array(out);
}

/** Centre and angular size (degrees) of a box, for framing the camera. */
export function frameOf(box: GeoBox) {
  const [w, s, dx, dy] = box;
  const lat = s + dy / 2;
  return { lon: wrapLon(w + dx / 2), lat, spanLon: dx * Math.max(0.25, Math.cos((lat * Math.PI) / 180)), spanLat: dy };
}
