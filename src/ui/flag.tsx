/** A country's outline filled with its own flag, and colours sampled from that flag. */
import { useEffect, useId, useMemo, useState } from 'react';
import type { Shape } from '../globe/geo';
import type { Country, CountryProps } from '../lib/types';
import { flagUrl } from './util';

const DEG = Math.PI / 180;

/** SVG path of the main landmass cluster, scaled into a w x h box. */
function silhouettePath(shape: Shape<CountryProps>, country: Country, w: number, h: number) {
  const [bw, bs, be, bn] = country.bbox;
  const east = be >= bw ? be : be + 360;
  const midLon = (bw + east) / 2;
  const span = (east - bw) / 2 + 1;
  const squeeze = Math.max(0.25, Math.cos(((bs + bn) / 2) * DEG));
  const unwrap = (lon: number) => ((((lon - midLon + 180) % 360) + 360) % 360) - 180;
  const keep = shape.polys.filter((_, i) => {
    const b = shape.boxes[i];
    const x = unwrap((b[0] + b[2]) / 2);
    const y = (b[1] + b[3]) / 2;
    return Math.abs(x) <= span && y >= bs - 1 && y <= bn + 1;
  });
  const rings = (keep.length ? keep : shape.polys).flatMap((p) => p.map((r) => r.map(([lon, lat]) => [unwrap(lon) * squeeze, -lat])));
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const ring of rings)
    for (const [x, y] of ring) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  const scale = Math.min(w / (x1 - x0 || 1), h / (y1 - y0 || 1));
  const dx = (w - (x1 - x0) * scale) / 2 - x0 * scale;
  const dy = (h - (y1 - y0) * scale) / 2 - y0 * scale;
  return rings.map((r) => 'M' + r.map(([x, y]) => `${(x * scale + dx).toFixed(1)} ${(y * scale + dy).toFixed(1)}`).join('L') + 'Z').join('');
}

export function FlagShape({ shape, country }: { shape: Shape<CountryProps> | null; country: Country }) {
  const W = 420;
  const H = 210;
  const clip = useId();
  const d = useMemo(() => (shape ? silhouettePath(shape, country, W - 8, H - 8) : ''), [shape, country]);
  if (!d) return null;
  return (
    <svg className="flagshape" viewBox={`-4 -4 ${W} ${H}`} aria-hidden>
      <clipPath id={clip}>
        <path d={d} />
      </clipPath>
      <path d={d} className="flagshape-back" />
      {country.iso2 ? (
        <image href={flagUrl(country.iso2, 640)} x="0" y="0" width={W - 8} height={H - 8} preserveAspectRatio="xMidYMid slice" clipPath={`url(#${clip})`} />
      ) : null}
      <path d={d} className="flagshape-edge" pathLength={1} />
    </svg>
  );
}

function luminance(r: number, g: number, b: number) {
  const f = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

const FALLBACK = { accent: '#2450b8', wash: '#e9eefb' };
const paletteCache = new Map<string, typeof FALLBACK>();

/** `accent` is dark enough to carry text on white; `wash` is a pale tint of the same hue. */
export function useFlagPalette(iso2: string) {
  const [palette, setPalette] = useState(paletteCache.get(iso2) ?? FALLBACK);
  useEffect(() => {
    const known = paletteCache.get(iso2);
    setPalette(known ?? FALLBACK);
    if (known || !iso2) return;
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 40;
      canvas.height = 28;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, 40, 28);
      const { data } = ctx.getImageData(0, 0, 40, 28);
      const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
      for (let i = 0; i < data.length; i += 4) {
        const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        if (sat < 60) continue;
        const key = ((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6);
        const e = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
        e.n += 1;
        e.r += r;
        e.g += g;
        e.b += b;
        buckets.set(key, e);
      }
      const top = [...buckets.values()].sort((a, b) => b.n - a.n)[0];
      if (!top) return;
      let [r, g, b] = [top.r / top.n, top.g / top.n, top.b / top.n];
      while (luminance(r, g, b) > 0.14) [r, g, b] = [r * 0.92, g * 0.92, b * 0.92];
      const hex = (v: number) => Math.round(v).toString(16).padStart(2, '0');
      const mix = (v: number) => v * 0.09 + 255 * 0.91;
      const next = { accent: `#${hex(r)}${hex(g)}${hex(b)}`, wash: `#${hex(mix(r))}${hex(mix(g))}${hex(mix(b))}` };
      paletteCache.set(iso2, next);
      if (alive) setPalette(next);
    };
    img.src = flagUrl(iso2, 80);
    return () => {
      alive = false;
    };
  }, [iso2]);
  return palette;
}
