/** Up to three countries side by side, with their outlines overlaid at true relative size. */
import { Plus, X } from 'lucide-react';
import { memo, useEffect, useMemo, useRef } from 'react';
import { live } from '../live';
import type { Shape } from '../globe/geo';
import type { Country, CountryProps, SeriesPoint } from '../lib/types';
import { TimeChart } from './Charts';
import { INDICATORS, type Indicator } from './indicators';
import { LiveBlock } from './parts';
import { full, useLive } from './util';

const SERIES_COLORS = ['#2a78d6', '#eb6834', '#4a3aa7'];
const DEG = Math.PI / 180;
const R = 6371;

/** Lambert azimuthal equal-area about the country's middle, in km: areas stay honest. */
function outlineKm(shape: Shape<CountryProps>, country: Country) {
  const [w, s, e, n] = country.bbox;
  const lon0 = (w + (e >= w ? e : e + 360)) / 2;
  const lat0 = (s + n) / 2;
  const half = ((e >= w ? e : e + 360) - w) / 2 + 2;
  const s0 = Math.sin(lat0 * DEG);
  const c0 = Math.cos(lat0 * DEG);
  const wrap = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;
  const rings = shape.polys
    .filter((_, i) => {
      const b = shape.boxes[i];
      return Math.abs(wrap((b[0] + b[2]) / 2 - lon0)) <= half && (b[1] + b[3]) / 2 >= s - 2 && (b[1] + b[3]) / 2 <= n + 2;
    })
    .flatMap((p) =>
      p.map((ring) =>
        ring.map(([lon, lat]) => {
          const dl = wrap(lon - lon0) * DEG;
          const sl = Math.sin(lat * DEG);
          const cl = Math.cos(lat * DEG);
          const k = Math.sqrt(2 / (1 + s0 * sl + c0 * cl * Math.cos(dl)));
          return [R * k * cl * Math.sin(dl), -R * k * (c0 * sl - s0 * cl * Math.cos(dl))];
        }),
      ),
    );
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rings)
    for (const [x, y] of r) {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return {
    d: rings.map((r) => 'M' + r.map(([x, y]) => `${Math.round(x - cx)} ${Math.round(y - cy)}`).join('L') + 'Z').join(''),
    reach: Math.max(x1 - x0, y1 - y0),
  };
}

function Metric({ indicator, picked }: { indicator: Indicator; picked: Country[] }) {
  const codes = picked.map((c) => c.iso3).join();
  const [series, retry] = useLive(`cmp:${indicator.code}:${codes}`, async (o) => {
    const all = await Promise.all(picked.map((c) => live.indicatorSeries(c.iso3, indicator.code, o)));
    return { data: all.map((a) => a.data ?? []) as SeriesPoint[][], source: all[0].source };
  });
  return (
    <div className="indicator">
      <h4>{indicator.label}</h4>
      <LiveBlock live={series} retry={retry} lines={3} tall credit={false}>
        {(data) => (
          <TimeChart
            label={indicator.label}
            format={indicator.format}
            lines={data.map((points, i) => ({ name: picked[i].name, color: SERIES_COLORS[i], points })).filter((l) => l.points.length)}
          />
        )}
      </LiveBlock>
    </div>
  );
}

export const ComparePanel = memo(function ComparePanel({
  ids,
  byId,
  shapeOf,
  ready,
  onRemove,
  onAdd,
  onClose,
}: {
  ids: string[];
  byId: Map<string, Country>;
  shapeOf: (id: string) => Shape<CountryProps> | null;
  /** The map shapes are parsed, so outlines can be drawn. */
  ready: boolean;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onClose: () => void;
}) {
  const picked = ids.map((id) => byId.get(id)).filter((c): c is Country => !!c);
  const outlines = useMemo(
    () =>
      picked.flatMap((c, i) => {
        const shape = shapeOf(c.id);
        return shape ? [{ c, color: SERIES_COLORS[i], ...outlineKm(shape, c) }] : [];
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ids.join(), byId, ready],
  );
  const reach = Math.max(1, ...outlines.map((o) => o.reach)) * 1.06;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  const [latestPop] = useLive('l:SP.POP.TOTL', (o) => live.indicatorLatest('SP.POP.TOTL', o));
  const population = (c: Country) => (latestPop.state === 'ready' ? latestPop.value.data?.[c.iso3]?.value : undefined) ?? c.population;

  return (
    <aside className="dossier compare" aria-label="Compare countries">
      <button type="button" className="icon close" aria-label="Close comparison" onClick={onClose}>
        <X size={18} />
      </button>
      <div className="scroll">
        <header className="hero">
          <h2 ref={heading} tabIndex={-1}>
            Side by side
          </h2>
          <p className="sub">Outlines share one equal-area scale, so their sizes are honest. Tap the map to add a third.</p>
        </header>
        <ul className="compare-picks">
          {picked.map((c, i) => (
            <li key={c.id}>
              <i style={{ background: SERIES_COLORS[i] }} aria-hidden />
              {c.flag} {c.name}
              <button type="button" className="icon" aria-label={`Remove ${c.name}`} onClick={() => onRemove(c.id)}>
                <X size={13} />
              </button>
            </li>
          ))}
          {picked.length < 3 && (
            <li>
              <button type="button" className="pill" onClick={onAdd}>
                <Plus size={14} aria-hidden /> Add a country
              </button>
            </li>
          )}
        </ul>
        {outlines.length > 0 && (
          <svg className="truesize" viewBox={`${-reach / 2} ${-reach / 2} ${reach} ${reach}`} role="img" aria-label="Outlines at true relative size">
            {[...outlines]
              .sort((a, b) => b.reach - a.reach)
              .map((o) => (
                <path key={o.c.id} d={o.d} fill={o.color} fillOpacity="0.42" stroke={o.color} strokeWidth={reach / 420} />
              ))}
          </svg>
        )}
        <table className="compare-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr">Measure</span>
              </th>
              {picked.map((c) => (
                <th key={c.id} scope="col">
                  {c.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(
              [
                ['Capital', (c: Country) => c.capital[0] ?? '—'],
                ['Area, km²', (c: Country) => (c.area ? full(c.area) : '—')],
                ['Population', (c: Country) => (population(c) ? full(population(c)!) : '—')],
                ['Languages', (c: Country) => c.languages.slice(0, 3).join(', ') || '—'],
                ['Money', (c: Country) => c.currencies[0]?.code ?? '—'],
              ] as const
            ).map(([label, get]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {picked.map((c) => (
                  <td key={c.id}>{get(c)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {picked.length > 0 && picked.every((c) => c.iso3) && INDICATORS.slice(0, 6).map((i) => <Metric key={i.code} indicator={i} picked={picked} />)}
        <p className="credit">
          Charts from{' '}
          <a className="source" href="https://data.worldbank.org" target="_blank" rel="noreferrer">
            World Bank Open Data
          </a>
        </p>
      </div>
    </aside>
  );
});
