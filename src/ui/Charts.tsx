import { useId, useMemo, useRef, useState } from 'react';
import type { SeriesPoint } from '../lib/types';

interface Line {
  name: string;
  color: string;
  points: SeriesPoint[];
}

const W = 360;
const H = 132;
const PAD = { top: 14, right: 8, bottom: 20, left: 8 };

/** One measure over time. Hover or use arrow keys to read a year. */
export function TimeChart({
  lines,
  format,
  label,
}: {
  lines: Line[];
  format: (v: number) => string;
  label: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const gradient = useId();

  const domain = useMemo(() => {
    const all = lines.flatMap((l) => l.points);
    if (!all.length) return null;
    const x0 = Math.min(...all.map((p) => p.year));
    const x1 = Math.max(...all.map((p) => p.year));
    let y0 = Math.min(...all.map((p) => p.value));
    let y1 = Math.max(...all.map((p) => p.value));
    // Areas read as magnitude, so start at zero unless the series barely moves relative to it.
    if (y0 > 0 && y0 < y1 * 0.6) y0 = 0;
    if (y1 === y0) y1 = y0 + 1;
    return { x0, x1: x1 === x0 ? x0 + 1 : x1, y0: y0 - (y0 === 0 ? 0 : (y1 - y0) * 0.1), y1: y1 + (y1 - y0) * 0.08 };
  }, [lines]);

  if (!domain) return <p className="notice">No figures published for this.</p>;
  const sx = (year: number) => PAD.left + ((year - domain.x0) / (domain.x1 - domain.x0)) * (W - PAD.left - PAD.right);
  const sy = (v: number) => H - PAD.bottom - ((v - domain.y0) / (domain.y1 - domain.y0)) * (H - PAD.top - PAD.bottom);
  const path = (pts: SeriesPoint[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.year).toFixed(1)} ${sy(p.value).toFixed(1)}`).join('');

  const year = hover ?? domain.x1;
  const nearest = (pts: SeriesPoint[]) =>
    pts.reduce<SeriesPoint | null>((best, p) => (!best || Math.abs(p.year - year) < Math.abs(best.year - year) ? p : best), null);

  const move = (clientX: number) => {
    const r = svg.current!.getBoundingClientRect();
    const t = ((clientX - r.left) / r.width) * W;
    const y = domain.x0 + ((t - PAD.left) / (W - PAD.left - PAD.right)) * (domain.x1 - domain.x0);
    setHover(Math.round(Math.max(domain.x0, Math.min(domain.x1, y))));
  };

  const readout = lines.map((l) => ({ line: l, p: nearest(l.points) }));

  return (
    <figure className="chart">
      <figcaption aria-live="polite">
        {readout.map(({ line, p }) => (
          <span key={line.name}>
            {lines.length > 1 && <i style={{ background: line.color }} />}
            {lines.length > 1 && <em>{line.name}</em>}
            <b>{p ? format(p.value) : '—'}</b>
          </span>
        ))}
        <small>{readout[0]?.p && lines.length === 1 ? readout[0].p.year : year}</small>
      </figcaption>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${label}, ${domain.x0} to ${domain.x1}. ${readout
          .map(({ line, p }) => (p ? `${line.name}: ${format(p.value)} in ${p.year}` : ''))
          .join('. ')}`}
        tabIndex={0}
        onPointerMove={(e) => move(e.clientX)}
        onPointerDown={(e) => move(e.clientX)}
        onPointerLeave={() => setHover(null)}
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          setHover(Math.max(domain.x0, Math.min(domain.x1, year + (e.key === 'ArrowLeft' ? -1 : 1))));
        }}
      >
        <defs>
          <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor={lines[0].color} stopOpacity="0.24" />
            <stop offset="1" stopColor={lines[0].color} stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <line className="axis" x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} />
        {lines.length === 1 && lines[0].points.length > 1 && (
          <path
            d={`${path(lines[0].points)}L${sx(lines[0].points.at(-1)!.year)} ${H - PAD.bottom}L${sx(lines[0].points[0].year)} ${H - PAD.bottom}Z`}
            fill={`url(#${gradient})`}
          />
        )}
        {lines.map((l) => (
          <path key={l.name} className="series" d={path(l.points)} stroke={l.color} pathLength={1} />
        ))}
        {hover !== null && <line className="cursor" x1={sx(year)} x2={sx(year)} y1={PAD.top - 6} y2={H - PAD.bottom} />}
        {readout.map(
          ({ line, p }) => p && <circle key={line.name} cx={sx(p.year)} cy={sy(p.value)} r="4" fill={line.color} stroke="var(--paper)" strokeWidth="2" />,
        )}
        <text x={PAD.left} y={H - 5}>
          {domain.x0}
        </text>
        <text x={W - PAD.right} y={H - 5} textAnchor="end">
          {domain.x1}
        </text>
      </svg>
    </figure>
  );
}
