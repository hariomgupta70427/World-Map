export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Wrap an angle in degrees to [-180, 180). */
export const wrapLon = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

/** Smallest curvature used by the unroll, so the flat map never divides by zero. */
export const K_MIN = 0.001;

export interface ViewState {
  /** Degrees. The point facing the camera. */
  lon: number;
  lat: number;
  /** Camera height above the surface, in globe radii. */
  alt: number;
  /** Radians of camera tilt. */
  pitch: number;
  /** 0 = globe, 1 = flat map. */
  morph: number;
}

/**
 * The one projection used everywhere (the GLSL twin lives in shaders.ts).
 * A sphere of radius 1/k with angles scaled by k: k = 1 is the globe, k -> 0 is a flat
 * equirectangular map. The result is recentred so (view.lon, view.lat) sits at (0, 0, 1).
 */
export function project(lon: number, lat: number, h: number, view: ViewState, out: [number, number, number]) {
  const k = Math.max(1 - view.morph, K_MIN);
  const dl = wrapLon(lon - view.lon) * DEG * k;
  const la = lat * DEG * k;
  const cl = Math.cos(la);
  const nx = Math.sin(dl) * cl;
  const ny = Math.sin(la);
  const nz = Math.cos(dl) * cl;
  const x = nx / k + nx * h;
  let y = ny / k + ny * h;
  let z = (nz - 1) / k + 1 + nz * h;

  const phi = view.lat * DEG * k;
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  y -= s / k;
  z -= (c - 1) / k + 1;
  out[0] = x;
  out[1] = y * c - z * s;
  out[2] = y * s + z * c + 1;
  return out;
}

/** Surface normal at (lon, lat) in the same view space as project(). */
export function normalAt(lon: number, lat: number, view: ViewState, out: [number, number, number]) {
  const k = Math.max(1 - view.morph, K_MIN);
  const dl = wrapLon(lon - view.lon) * DEG * k;
  const la = lat * DEG * k;
  const cl = Math.cos(la);
  const nx = Math.sin(dl) * cl;
  const ny = Math.sin(la);
  const nz = Math.cos(dl) * cl;
  const phi = view.lat * DEG * k;
  const c = Math.cos(phi);
  const s = Math.sin(phi);
  out[0] = nx;
  out[1] = ny * c - nz * s;
  out[2] = ny * s + nz * c;
  return out;
}

/** Where the sun is overhead right now (degrees). Accurate to a fraction of a degree. */
export function subsolarPoint(date: Date): { lon: number; lat: number } {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * DEG;
  const lambda = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG;
  const eps = (23.439 - 4e-7 * n) * DEG;
  const lat = Math.asin(Math.sin(eps) * Math.sin(lambda)) * RAD;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lambda), Math.cos(lambda)) * RAD;
  const gmst = ((18.697374558 + 24.06570982441908 * n) % 24) * 15;
  return { lon: wrapLon(ra - gmst), lat };
}

/** Points along the great circle from a to b, [lon, lat] degrees. */
export function greatCircle(a: [number, number], b: [number, number], steps = 48): [number, number][] {
  const v = (lon: number, lat: number) => {
    const cl = Math.cos(lat * DEG);
    return [cl * Math.cos(lon * DEG), cl * Math.sin(lon * DEG), Math.sin(lat * DEG)];
  };
  const p = v(a[0], a[1]);
  const q = v(b[0], b[1]);
  const om = Math.acos(clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1));
  const so = Math.sin(om);
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wa = so < 1e-6 ? 1 - t : Math.sin((1 - t) * om) / so;
    const wb = so < 1e-6 ? t : Math.sin(t * om) / so;
    const x = p[0] * wa + q[0] * wb;
    const y = p[1] * wa + q[1] * wb;
    const z = p[2] * wa + q[2] * wb;
    out.push([Math.atan2(y, x) * RAD, Math.atan2(z, Math.hypot(x, y)) * RAD]);
  }
  return out;
}
