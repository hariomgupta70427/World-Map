/** Repaint and raise the whole planet by one measure, and travel through the years. */
import { Pause, Play, X } from 'lucide-react';
import { memo, useEffect, useMemo, useState } from 'react';
import { live } from '../live';
import type { Country, SeriesPoint } from '../lib/types';
import { INDICATORS } from './indicators';
import { useLive } from './util';

/** Lightness climbs steadily (indigo to pale gold), so more always reads as brighter. */
const RAMP: [number, number, number][] = [
  [42, 30, 92],
  [99, 35, 122],
  [166, 46, 112],
  [222, 78, 78],
  [247, 143, 52],
  [252, 232, 150],
];

function rampColor(t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t)) * (RAMP.length - 1);
  const i = Math.min(RAMP.length - 2, Math.floor(x));
  const f = x - i;
  return [0, 1, 2].map((c) => Math.round(RAMP[i][c] + (RAMP[i + 1][c] - RAMP[i][c]) * f)) as [number, number, number];
}

export type LensPaint = Map<string, { color: [number, number, number]; height: number; label: string }>;

/** Value in `year`, or the latest one at most eight years before it. */
function valueAt(series: SeriesPoint[], year: number) {
  let best: SeriesPoint | null = null;
  for (const p of series) if (p.year <= year) best = p;
  return best && year - best.year <= 8 ? best : null;
}

export const LensPanel = memo(function LensPanel({
  code,
  countries,
  onCode,
  onPaint,
  onPick,
  onClose,
}: {
  code: string;
  countries: Country[];
  onCode: (code: string) => void;
  onPaint: (paint: LensPaint | null) => void;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const indicator = INDICATORS.find((i) => i.code === code) ?? INDICATORS[0];
  const [data, retry] = useLive(`all:${indicator.code}`, (o) => live.indicatorAll(indicator.code, o));
  const series = data.state === 'ready' ? data.value.data : null;
  const [year, setYear] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);

  const span = useMemo(() => {
    if (!series) return null;
    const count = new Map<number, number>();
    for (const s of Object.values(series)) for (const p of s) count.set(p.year, (count.get(p.year) ?? 0) + 1);
    const good = [...count].filter(([, n]) => n >= 60).map(([y]) => y);
    return good.length ? ([Math.min(...good), Math.max(...good)] as const) : null;
  }, [series]);

  // Scale fixed over all years, so colours and heights mean the same thing while time moves.
  const scale = useMemo(() => {
    if (!series) return null;
    const values = Object.values(series)
      .flatMap((s) => s.map((p) => p.value))
      .filter((v) => !indicator.log || v > 0)
      .sort((a, b) => a - b);
    if (!values.length) return null;
    const lo = values[0];
    const hi = values[values.length - 1];
    const floor = values[Math.floor(values.length * 0.02)];
    const ceil = values[Math.floor(values.length * 0.985)];
    return {
      lo,
      hi,
      /** Colour follows standing among all values, so neighbours stay distinguishable. */
      colour: (v: number) => {
        let a = 0;
        let b = values.length - 1;
        while (a < b) {
          const m = (a + b) >> 1;
          if (values[m] < v) a = m + 1;
          else b = m;
        }
        return a / (values.length - 1 || 1);
      },
      /** Height follows the amount itself; very skewed measures are softened by a root. */
      rise: (v: number) =>
        indicator.log
          ? Math.pow(Math.max(0, v) / (hi || 1), 0.42)
          : Math.max(0, Math.min(1, (v - floor) / (ceil - floor || 1))),
    };
  }, [series, indicator]);

  useEffect(() => {
    setYear(null);
    setPlaying(false);
  }, [code]);

  const shown = year ?? span?.[1] ?? null;

  useEffect(() => {
    if (!playing || !span) return;
    const id = window.setInterval(() => {
      setYear((y) => {
        const next = (y ?? span[0]) + 1;
        if (next > span[1]) {
          setPlaying(false);
          return span[1];
        }
        return next;
      });
    }, 420);
    return () => window.clearInterval(id);
  }, [playing, span]);

  const table = useMemo(() => {
    if (!series || !scale || shown === null) return [];
    return countries
      .flatMap((c) => {
        const p = c.iso3 && series[c.iso3] ? valueAt(series[c.iso3], shown) : null;
        return p ? [{ c, v: p.value }] : [];
      })
      .sort((a, b) => b.v - a.v);
  }, [series, scale, shown, countries]);

  useEffect(() => {
    if (!scale || !table.length) {
      onPaint(new Map());
      return;
    }
    const paint: LensPaint = new Map(
      table.map(({ c, v }, i) => [
        c.id,
        { color: rampColor(scale.colour(v)), height: 0.04 + scale.rise(v) * 0.96, label: `${indicator.format(v)} · #${i + 1} in ${shown}` },
      ]),
    );
    onPaint(paint);
  }, [table, scale, onPaint, indicator, shown]);

  useEffect(() => () => onPaint(null), [onPaint]);

  return (
    <section className="lens" aria-label="Data view">
      <header>
        <h2>{indicator.label}</h2>
        <button type="button" className="icon" aria-label="Close data view" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className="lens-picks" role="group" aria-label="Measure">
        {INDICATORS.map((i) => (
          <button key={i.code} type="button" aria-pressed={i.code === indicator.code} onClick={() => onCode(i.code)}>
            {i.short}
          </button>
        ))}
      </div>
      <div role="status">
        {data.state === 'loading' && <p className="lens-note">Fetching every country from the World Bank…</p>}
        {data.state === 'error' && (
          <p className="lens-note">
            Couldn’t load this. {data.message}{' '}
            <button type="button" className="link" onClick={retry}>
              Try again
            </button>
          </p>
        )}
      </div>
      {data.state === 'ready' && (!span || !scale) && <p className="lens-note">Too few countries report this to draw it.</p>}
      {series && span && scale && shown !== null && (
        <>
          <div className="lens-time">
            <button
              type="button"
              className="icon"
              aria-label={playing ? 'Pause' : 'Play through the years'}
              onClick={() => {
                if (!playing && shown >= span[1]) setYear(span[0]);
                setPlaying(!playing);
              }}
            >
              {playing ? <Pause size={16} /> : <Play size={16} />}
            </button>
            <input
              type="range"
              min={span[0]}
              max={span[1]}
              value={shown}
              aria-label="Year"
              onChange={(e) => {
                setPlaying(false);
                setYear(Number(e.target.value));
              }}
            />
            <output aria-live={playing ? 'off' : 'polite'}>{shown}</output>
          </div>
          <div className="lens-legend">
            <span>{indicator.format(scale.lo)}</span>
            <i style={{ background: `linear-gradient(90deg, ${RAMP.map((c) => `rgb(${c})`).join(', ')})` }} />
            <span>{indicator.format(scale.hi)}</span>
          </div>
          <ol className="lens-top">
            {table.slice(0, 5).map(({ c, v }) => (
              <li key={c.id}>
                <button type="button" onClick={() => onPick(c.id)}>
                  <span>
                    {c.flag} {c.name}
                  </span>
                  <b>{indicator.format(v)}</b>
                </button>
              </li>
            ))}
          </ol>
          <p className="lens-note">
            {table.length} countries with data. Brighter ranks higher; taller means more.{' '}
            <a href={data.state === 'ready' ? data.value.source.url : '#'} target="_blank" rel="noreferrer">
              World Bank
            </a>
          </p>
        </>
      )}
    </section>
  );
});
