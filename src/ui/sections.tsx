import { ArrowRightLeft, ChevronDown, Pause, Play, Sunrise, Sunset, Volume2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { live } from '../live';
import type { Country, Heritage, Person, Quake, RadioStation, WikiImage, WikiSection } from '../lib/types';
import { TimeChart } from './Charts';
import { INDICATORS, WMO, type Indicator } from './indicators';
import { LiveBlock, Section, Skeleton } from './parts';
import { compact, full, localTime, offsetLabel, useLive, useNow, useSeen, zoneOffset } from './util';

/** A section that asks its sources only once the reader gets near it. */
export function Lazy({ id, title, owner, aside, children }: { id: string; title: string; owner: string; aside?: ReactNode; children: () => ReactNode }) {
  const [ref, seen] = useSeen<HTMLDivElement>(owner);
  return (
    <div ref={ref}>
      <Section id={id} title={title} aside={aside}>
        {seen ? children() : <Skeleton lines={3} />}
      </Section>
    </div>
  );
}

/* ------------------------------------------------------------------ right now */

export function Clocks({ zones }: { zones: string[] }) {
  const now = useNow(1000);
  const [all, setAll] = useState(false);
  if (!zones.length) return null;
  const main = zones[0];
  const offset = zoneOffset(main, now);
  const diff = offset - -now.getTimezoneOffset();
  const hours = Math.abs(diff) / 60;
  const unique = [...new Map(zones.map((z) => [zoneOffset(z, now), z])).values()];
  return (
    <div className="clock">
      <time className="clock-main">{localTime(main, now, { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time>
      <p>
        {localTime(main, now, { weekday: 'long', day: 'numeric', month: 'long' })}
        <br />
        {offsetLabel(offset)}, {diff === 0 ? 'same time as you' : `${full(hours, 2)} h ${diff > 0 ? 'ahead of' : 'behind'} you`}
      </p>
      {unique.length > 1 && (
        <>
          <button type="button" className="link" aria-expanded={all} onClick={() => setAll(!all)}>
            {unique.length} time zones <ChevronDown size={13} aria-hidden />
          </button>
          {all && (
            <ul className="zones">
              {unique.map((z) => (
                <li key={z}>
                  <span>{z.split('/').pop()!.replace(/_/g, ' ')}</span>
                  <b>{localTime(z, now)}</b>
                  <small>{offsetLabel(zoneOffset(z, now))}</small>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

export function WeatherBlock({ lat, lon, place }: { lat: number; lon: number; place: string }) {
  const [weather, retry] = useLive(`wx:${lat},${lon}`, (o) => live.weather(lat, lon, o));
  const [air] = useLive(`air:${lat},${lon}`, (o) => live.airQuality(lat, lon, o));
  const aqi = air.state === 'ready' ? air.value.data?.usAqi : undefined;
  const aqiWord = aqi === undefined ? '' : aqi <= 50 ? 'Good' : aqi <= 100 ? 'Moderate' : aqi <= 150 ? 'Poor for some' : aqi <= 200 ? 'Unhealthy' : 'Very unhealthy';
  return (
    <LiveBlock live={weather} retry={retry} lines={3} tall empty="No forecast for this point.">
      {(w) => {
        const rise = w.sunrise.slice(11, 16);
        const set = w.sunset.slice(11, 16);
        const lo = Math.min(...w.daily.map((d) => d.min));
        const hi = Math.max(...w.daily.map((d) => d.max));
        return (
          <div className="weather">
            <div className="weather-now">
              <b>{Math.round(w.temperature)}°</b>
              <p>
                {WMO[w.code] ?? 'Weather'} in {place}
                <br />
                <small>
                  Feels {Math.round(w.apparent)}° · humidity {Math.round(w.humidity)}% · wind {Math.round(w.wind)} km/h
                </small>
              </p>
            </div>
            <p className="weather-extra">
              <span>
                <Sunrise size={15} aria-hidden /> {rise}
              </span>
              <span>
                <Sunset size={15} aria-hidden /> {set}
              </span>
              {aqi !== undefined && (
                <span>
                  Air: <b>{aqiWord}</b> (US AQI {Math.round(aqi)})
                </span>
              )}
            </p>
            <ol className="forecast">
              {w.daily.slice(0, 7).map((d, i) => (
                <li key={d.date} title={WMO[d.code]}>
                  <span>{i === 0 ? 'Today' : new Date(`${d.date}T12:00`).toLocaleDateString(undefined, { weekday: 'short' })}</span>
                  <div className="range">
                    <i style={{ top: `${((hi - d.max) / (hi - lo || 1)) * 100}%`, bottom: `${((d.min - lo) / (hi - lo || 1)) * 100}%` }} />
                  </div>
                  <span className="sr">{WMO[d.code]}</span>
                  <b>
                    <span className="sr">High </span>
                    {Math.round(d.max)}°
                  </b>
                  <small>
                    <span className="sr">Low </span>
                    {Math.round(d.min)}°
                  </small>
                </li>
              ))}
            </ol>
          </div>
        );
      }}
    </LiveBlock>
  );
}

export function Money({ code, name }: { code: string; name: string }) {
  const home = code === 'INR' ? 'USD' : 'INR';
  const [rates, retry] = useLive(`fx:${code}`, (o) => live.exchangeRates(code, o));
  const [typed, setTyped] = useState<string | null>(null);
  // For the rupee, "one dollar is how many rupees" is the question people ask.
  const [flipped, setFlipped] = useState(code === 'INR');
  return (
    <LiveBlock live={rates} retry={retry} lines={2} empty={`No exchange rate for the ${name}.`}>
      {(fx) => {
        const rate = fx.rates[home];
        if (!rate) return <p className="notice">No exchange rate for the {name}.</p>;
        // Start from an amount that converts to a readable number.
        const unit = flipped ? 1 / rate : rate;
        const amount = typed ?? (unit < 0.05 ? '1000' : unit < 0.5 ? '100' : '1');
        const n = Number(amount) || 0;
        const [from, to, value] = flipped ? [home, code, n / rate] : [code, home, n * rate];
        return (
          <div className="money">
            <label>
              <span>{from}</span>
              <input type="number" inputMode="decimal" min="0" value={amount} onChange={(e) => setTyped(e.target.value)} />
            </label>
            <button type="button" className="icon" aria-label="Swap currencies" onClick={() => {
              setFlipped(!flipped);
              setTyped(null);
            }}>
              <ArrowRightLeft size={16} />
            </button>
            <output>
              <span>{to}</span>
              <b>{full(value, value < 10 ? 4 : 2)}</b>
            </output>
            <small>
              {name}, rate of {fx.date}
            </small>
          </div>
        );
      }}
    </LiveBlock>
  );
}

export function Holidays({ iso2 }: { iso2: string }) {
  const [holidays, retry] = useLive(`hol:${iso2}`, (o) => live.holidays(iso2, o));
  return (
    <LiveBlock live={holidays} retry={retry} lines={3} isEmpty={(d) => !d.length} empty="The holiday calendar we use doesn’t cover this country.">
      {(days) => (
        <ul className="rows">
          {days.slice(0, 5).map((h) => (
            <li key={h.date + h.name}>
              <time>{new Date(`${h.date}T12:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}</time>
              <span>
                {h.name}
                {h.localName !== h.name && <small>{h.localName}</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </LiveBlock>
  );
}

/* ------------------------------------------------------------------ numbers */

function IndicatorCard({ country, indicator, color }: { country: Country; indicator: Indicator; color: string }) {
  const [ref, seen] = useSeen<HTMLDivElement>(country.id + indicator.code);
  const [series, retry] = useLive(seen ? `s:${country.iso3}:${indicator.code}` : null, (o) =>
    live.indicatorSeries(country.iso3, indicator.code, o),
  );
  const [latest] = useLive(seen ? `l:${indicator.code}` : null, (o) => live.indicatorLatest(indicator.code, o));

  let rank: string | null = null;
  if (latest.state === 'ready' && latest.value.data) {
    const all = latest.value.data;
    const mine = all[country.iso3];
    if (mine) {
      const values = Object.values(all).map((p) => p.value);
      rank = `${values.filter((v) => v > mine.value).length + 1} of ${values.length}`;
    }
  }

  return (
    <div className="indicator" ref={ref}>
      <h4>{indicator.label}</h4>
      {rank && (
        <p className="rank" title="Rank among countries with data, highest value first">
          Ranks {rank}
        </p>
      )}
      <LiveBlock live={series} retry={retry} lines={3} tall credit={false} isEmpty={(d) => !d.length} empty="No figures published for this.">
        {(points) => <TimeChart label={indicator.label} format={indicator.format} lines={[{ name: country.name, color, points }]} />}
      </LiveBlock>
    </div>
  );
}

export function Numbers({ country, color }: { country: Country; color: string }) {
  const [more, setMore] = useState(false);
  if (!country.iso3) return <p className="notice">The World Bank publishes no figures for this territory.</p>;
  return (
    <>
      {INDICATORS.slice(0, more ? INDICATORS.length : 5).map((i) => (
        <IndicatorCard key={country.id + i.code} country={country} indicator={i} color={color} />
      ))}
      <button type="button" className="more" onClick={() => setMore(!more)}>
        {more ? 'Show fewer' : `Show ${INDICATORS.length - 5} more measures`}
      </button>
      <p className="credit">
        From{' '}
        <a className="source" href={`https://data.worldbank.org/country/${country.iso2.toLowerCase()}`} target="_blank" rel="noreferrer">
          World Bank Open Data
        </a>
      </p>
    </>
  );
}

/* ------------------------------------------------------------------ pictures and places */

function Lightbox({ image, onClose }: { image: WikiImage | null; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (image && !ref.current?.open) ref.current?.showModal();
    if (!image) ref.current?.close();
  }, [image]);
  return (
    <dialog ref={ref} className="lightbox" onClose={onClose} onClick={onClose}>
      {image && (
        <figure onClick={(e) => e.stopPropagation()}>
          <img src={image.full} alt={image.caption || 'Photograph'} />
          <figcaption>
            {image.caption}{' '}
            <a href={image.page} target="_blank" rel="noreferrer">
              Author and licence
            </a>
            <button type="button" onClick={onClose}>
              Close
            </button>
          </figcaption>
        </figure>
      )}
    </dialog>
  );
}

export function Photos({ title }: { title: string }) {
  const [images, retry] = useLive(`img:${title}`, (o) => live.wikiImages(title, o));
  const [open, setOpen] = useState<WikiImage | null>(null);
  return (
    <LiveBlock live={images} retry={retry} lines={2} tall isEmpty={(d) => !d.length} empty="No photographs found.">
      {(list) => (
        <>
          <ul className="photos">
            {list.slice(0, 12).map((im) => (
              <li key={im.thumb}>
                <button type="button" onClick={() => setOpen(im)} aria-label={`Enlarge: ${im.caption || 'photograph'}`}>
                  <img src={im.thumb} alt={im.caption} loading="lazy" />
                </button>
              </li>
            ))}
          </ul>
          <Lightbox image={open} onClose={() => setOpen(null)} />
        </>
      )}
    </LiveBlock>
  );
}

export function HeritageList({ qid, onSites, onLocate }: { qid: string; onSites: (s: Heritage[]) => void; onLocate: (s: Heritage) => void }) {
  const [sites, retry] = useLive(`her:${qid}`, (o) => live.heritageSites(qid, o));
  const [all, setAll] = useState(false);
  const data = sites.state === 'ready' ? sites.value.data : null;
  useEffect(() => {
    if (!data) return;
    onSites(data);
    return () => onSites([]);
  }, [data, onSites]);
  return (
    <LiveBlock live={sites} retry={retry} lines={4} tall isEmpty={(d) => !d.length} empty="No World Heritage Sites listed here.">
      {(list) => (
        <>
          <p className="lede">
            {list.length} listed {list.length === 1 ? 'site' : 'sites'}, marked on the map.
          </p>
          <ul className="sites">
            {list.slice(0, all ? list.length : 6).map((s) => (
              <li key={s.url}>
                <button type="button" onClick={() => onLocate(s)} disabled={s.lat === null}>
                  {s.image ? <img src={s.image} alt="" loading="lazy" /> : <span className="noimg" />}
                  <span>{s.name}</span>
                </button>
              </li>
            ))}
          </ul>
          {list.length > 6 && (
            <button type="button" className="more" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${list.length}`}
            </button>
          )}
        </>
      )}
    </LiveBlock>
  );
}

/* ------------------------------------------------------------------ people, sound, earth */

export function People({ people }: { people: Person[] }) {
  return (
    <ul className="people">
      {people.map((p) => (
        <li key={p.role + p.name}>
          {p.image ? <img src={p.image} alt="" loading="lazy" /> : <span className="noimg" aria-hidden />}
          <a href={p.url} target="_blank" rel="noreferrer">
            {p.name}
          </a>
          <small>{p.role}</small>
        </li>
      ))}
    </ul>
  );
}

export function Anthem({ name, audio }: { name: string; audio: string | null }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  if (!audio) return <p>{name}</p>;
  return (
    <span className="anthem">
      <button
        type="button"
        className="icon"
        aria-label={playing ? 'Pause anthem' : 'Play anthem'}
        onClick={() => (playing ? ref.current?.pause() : void ref.current?.play().catch(() => setPlaying(false)))}
      >
        {playing ? <Pause size={15} /> : <Play size={15} />}
      </button>
      {name}
      <audio ref={ref} src={audio} preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
    </span>
  );
}

export function RadioList({ iso2, current, onPlay }: { iso2: string; current: RadioStation | null; onPlay: (s: RadioStation | null) => void }) {
  const [stations, retry] = useLive(`radio:${iso2}`, (o) => live.radioStations(iso2, o));
  const [all, setAll] = useState(false);
  const playsHls = useMemo(() => !!document.createElement('audio').canPlayType('application/vnd.apple.mpegurl'), []);
  return (
    <LiveBlock live={stations} retry={retry} lines={4} isEmpty={(d) => !d.length} empty="No radio stations found for this country.">
      {(list) => {
        const playable = list.filter((s) => playsHls || !s.hls);
        return (
          <>
            <ul className="stations">
              {playable.slice(0, all ? 30 : 6).map((s) => {
                const on = current?.id === s.id;
                return (
                  <li key={s.id}>
                    <button type="button" aria-pressed={on} onClick={() => onPlay(on ? null : s)}>
                      {on ? <Volume2 size={15} aria-hidden /> : <Play size={15} aria-hidden />}
                      <span>{s.name}</span>
                      <small>{[s.language, ...s.tags].filter(Boolean).slice(0, 3).join(' · ')}</small>
                    </button>
                  </li>
                );
              })}
            </ul>
            {playable.length > 6 && (
              <button type="button" className="more" onClick={() => setAll(!all)}>
                {all ? 'Show fewer' : 'More stations'}
              </button>
            )}
          </>
        );
      }}
    </LiveBlock>
  );
}

export function Quakes({ bbox, onQuakes, onLocate }: { bbox: [number, number, number, number]; onQuakes: (q: Quake[]) => void; onLocate: (q: Quake) => void }) {
  const [quakes, retry] = useLive(`q:${bbox.join()}`, (o) => live.quakes(bbox, o));
  const data = quakes.state === 'ready' ? quakes.value.data : null;
  useEffect(() => {
    if (!data) return;
    onQuakes(data);
    return () => onQuakes([]);
  }, [data, onQuakes]);
  return (
    <LiveBlock live={quakes} retry={retry} lines={3} isEmpty={(d) => !d.length} empty="No earthquakes of magnitude 4 or more in or around this country in the past 30 days.">
      {(list) => (
        <>
          <p className="lede">
            {list.length} of magnitude 4+ in the surrounding region over 30 days, pulsing on the map.
          </p>
          <ul className="rows">
            {[...list]
              .sort((a, b) => b.mag - a.mag)
              .slice(0, 6)
              .map((q) => (
                <li key={q.id}>
                  <b className="mag">{q.mag.toFixed(1)}</b>
                  <button type="button" onClick={() => onLocate(q)}>
                    {q.place}
                    <small>
                      {new Date(q.time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}, {full(q.depth)} km deep
                    </small>
                  </button>
                </li>
              ))}
          </ul>
        </>
      )}
    </LiveBlock>
  );
}

/* ------------------------------------------------------------------ story */

function Chapter({ section, open, onToggle }: { section: WikiSection; open: boolean; onToggle: () => void }) {
  return (
    <div className="chapter">
      <h4>
        <button type="button" aria-expanded={open} onClick={onToggle}>
          {section.title}
          <ChevronDown size={16} aria-hidden />
        </button>
      </h4>
      {open && (
        <div className="prose">
          {section.paragraphs.map((p, i) => (
            <p key={i}>{p}</p>
          ))}
        </div>
      )}
    </div>
  );
}

export function Story({ title }: { title: string }) {
  const [sections, retry] = useLive(`sec:${title}`, (o) => live.wikiSections(title, o));
  const [open, setOpen] = useState<string | null>(null);
  return (
    <LiveBlock live={sections} retry={retry} lines={5} isEmpty={(d) => !d.length} empty="No article text found.">
      {(list) => (
        <>
          {list.map((s) => (
            <Chapter key={s.title} section={s} open={open === s.title} onToggle={() => setOpen(open === s.title ? null : s.title)} />
          ))}
        </>
      )}
    </LiveBlock>
  );
}

export function Books({ name }: { name: string }) {
  const [books, retry] = useLive(`books:${name}`, (o) => live.books(name, o));
  return (
    <LiveBlock live={books} retry={retry} lines={3} isEmpty={(d) => !d.length} empty="No books found.">
      {(list) => (
        <ul className="books">
          {list.slice(0, 8).map((b) => (
            <li key={b.url}>
              <a href={b.url} target="_blank" rel="noreferrer">
                {b.cover ? <img src={b.cover} alt="" loading="lazy" /> : <span className="noimg" aria-hidden />}
                <span>{b.title}</span>
                <small>
                  {b.author}
                  {b.year ? `, ${b.year}` : ''}
                </small>
              </a>
            </li>
          ))}
        </ul>
      )}
    </LiveBlock>
  );
}

export const populationLine = (v: number) => `${compact(v, 2)} (${full(v)})`;
