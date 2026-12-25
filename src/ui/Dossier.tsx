import { Check, Link2, Scale, X } from 'lucide-react';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { Shape } from '../globe/geo';
import type { Marker } from '../globe/overlay';
import type { Country, CountryProps, Heritage, Place, Quake, RadioStation } from '../lib/types';
import { live } from '../live';
import { FlagShape, useFlagPalette } from './flag';
import { Facts, LiveBlock, Section } from './parts';
import { Anthem, Books, Clocks, HeritageList, Holidays, Lazy, Money, Numbers, People, Photos, populationLine, Quakes, RadioList, Story, WeatherBlock } from './sections';
import { compact, full, useLive } from './util';

export interface DossierActions {
  close(): void;
  openCountry(id: string): void;
  openRegion(countryId: string, regionId: string): void;
  compare(id: string): void;
  lookAt(lon: number, lat: number, alt?: number): void;
  setMarkers(group: 'heritage' | 'quake', markers: Marker[]): void;
  play(station: RadioStation | null): void;
}

interface RegionItem {
  id: string;
  name: string;
}

export function useCopyLink() {
  const [copied, setCopied] = useState(false);
  const copy = useCallback(() => {
    void navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    });
  }, []);
  return [copied, copy] as const;
}

/** Bottom-sheet drag on small screens: two resting heights. */
export function useSheet() {
  const [tall, setTall] = useState(false);
  const start = useRef<number | null>(null);
  const grip = {
    onPointerDown: (e: React.PointerEvent) => {
      start.current = e.clientY;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerUp: (e: React.PointerEvent) => {
      if (start.current === null) return;
      const dy = e.clientY - start.current;
      start.current = null;
      setTall(Math.abs(dy) < 8 ? (t) => !t : dy < 0);
    },
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setTall((t) => !t);
      }
    },
  };
  return { tall, grip };
}

const NAV: [string, string][] = [
  ['about', 'About'],
  ['now', 'Right now'],
  ['numbers', 'Numbers'],
  ['places', 'Places'],
  ['people', 'Leaders'],
  ['listen', 'Radio'],
  ['story', 'Story'],
];

export const Dossier = memo(function Dossier({
  country,
  shape,
  byId,
  regions,
  cities,
  station,
  actions,
}: {
  country: Country;
  shape: Shape<CountryProps> | null;
  byId: Map<string, Country>;
  regions: RegionItem[];
  cities: Place[];
  station: RadioStation | null;
  actions: DossierActions;
}) {
  const palette = useFlagPalette(country.iso2);
  const sheet = useSheet();
  const [copied, copy] = useCopyLink();
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [allRegions, setAllRegions] = useState(false);

  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
    setAllRegions(false);
  }, [country.id]);

  const [summary, retrySummary] = useLive(`sum:${country.wiki}`, (o) => live.wikiSummary(country.wiki, o));
  const [facts, retryFacts] = useLive(`facts:${country.qid}`, (o) => live.countryFacts(country.qid, o));
  const known = facts.state === 'ready' ? facts.value.data : null;

  // The bundled figure is a 2019 estimate; prefer the World Bank's latest.
  const [latestPop] = useLive('l:SP.POP.TOTL', (o) => live.indicatorLatest('SP.POP.TOTL', o));
  const fresh = latestPop.state === 'ready' && country.iso3 ? latestPop.value.data?.[country.iso3] : undefined;
  const population = fresh?.value ?? country.population;
  const populationYear = fresh ? String(fresh.year) : 'older estimate';

  const { setMarkers, lookAt } = actions;
  const onSites = useCallback(
    (sites: Heritage[]) =>
      setMarkers(
        'heritage',
        sites
          .filter((s) => s.lat !== null && s.lon !== null)
          .map((s) => ({ id: s.url, lat: s.lat!, lon: s.lon!, kind: 'heritage' as const, title: s.name, url: s.url })),
      ),
    [setMarkers],
  );
  const onQuakes = useCallback(
    (quakes: Quake[]) =>
      setMarkers(
        'quake',
        quakes.map((q) => ({ id: q.id, lat: q.lat, lon: q.lon, kind: 'quake' as const, title: `Magnitude ${q.mag.toFixed(1)}`, detail: q.place, weight: q.mag, url: q.url })),
      ),
    [setMarkers],
  );

  const point = country.capitalLatLng ?? country.latlng;
  const capital = country.capital[0] ?? country.name;
  const currency = country.currencies[0];
  const [w, s, e, n] = country.bbox;
  const around: [number, number, number, number] = [w - 2, Math.max(-90, s - 2), (e < w ? e + 360 : e) + 2, Math.min(90, n + 2)];
  const native = country.native.find((x) => x.name !== country.name);
  const jump = (id: string) => scroller.current?.querySelector(`#s-${id}`)?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });

  return (
    <aside
      className={`dossier${sheet.tall ? ' tall' : ''}`}
      style={{ '--accent': palette.accent, '--wash': palette.wash } as React.CSSProperties}
      aria-label={`${country.name}: details`}
    >
      <button type="button" className="grip" aria-label={sheet.tall ? 'Shrink panel' : 'Expand panel'} {...sheet.grip}>
        <i />
      </button>
      <button type="button" className="icon close" aria-label="Close" onClick={actions.close}>
        <X size={18} />
      </button>
      <div className="scroll" ref={scroller}>
        <header className="hero" key={country.id}>
          <FlagShape shape={shape} country={country} />
          <h2 ref={heading} tabIndex={-1} style={{ '--len': country.name.length } as React.CSSProperties}>
            {country.name}
          </h2>
          {native && (
            <p className="native" lang={native.lang}>
              {native.name}
            </p>
          )}
          <p className="sub">
            {[country.official !== country.name ? country.official : null, country.subregion || country.region].filter(Boolean).join(' · ')}
          </p>
          <div className="actions">
            <button type="button" className="pill" onClick={() => actions.compare(country.id)}>
              <Scale size={15} aria-hidden /> Compare
            </button>
            <button type="button" className="pill" onClick={copy}>
              {copied ? <Check size={15} aria-hidden /> : <Link2 size={15} aria-hidden />} {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        </header>

        <nav className="jump" aria-label="Sections">
          {NAV.map(([id, label]) => (
            <button key={id} type="button" onClick={() => jump(id)}>
              {label}
            </button>
          ))}
          {regions.length > 0 && (
            <button type="button" onClick={() => jump('regions')}>
              Regions
            </button>
          )}
        </nav>

        <Section id="about" title={`About ${country.name}`}>
          <LiveBlock live={summary} retry={retrySummary} lines={5} empty="No summary found.">
            {(sum) => <p className="summary">{sum.extract}</p>}
          </LiveBlock>
          <Facts
            rows={[
              ['Capital', country.capital.join(', ')],
              ['Population', population ? `${populationLine(population)}, ${populationYear}` : null],
              ['Area', country.area ? `${full(country.area)} km²` : null],
              ['People per km²', population && country.area ? full(population / country.area, 1) : null],
              ['Languages', country.languages.join(', ')],
              ['Money', country.currencies.map((c) => `${c.name} (${c.symbol || c.code})`).join(', ')],
              ['People are called', country.demonym],
              ['Phone code', country.callingCodes.slice(0, 3).join(', ')],
              ['Web domain', country.tld[0]],
              ['Coastline', country.landlocked ? 'Landlocked' : null],
              ['UN member', country.unMember ? 'Yes' : 'No'],
            ]}
          />
          {country.borders.length > 0 && (
            <>
              <h4>Neighbours</h4>
              <ul className="chips">
                {country.borders.map((id) => {
                  const other = byId.get(id);
                  return other ? (
                    <li key={id}>
                      <button type="button" onClick={() => actions.openCountry(id)}>
                        {other.flag} {other.name}
                      </button>
                    </li>
                  ) : null;
                })}
              </ul>
            </>
          )}
        </Section>

        <Section id="now" title="Right now">
          <Clocks zones={country.timezones} />
        </Section>
        <Lazy id="weather" title={`Weather in ${capital}`} owner={country.id}>
          {() => <WeatherBlock lat={point[0]} lon={point[1]} place={capital} />}
        </Lazy>
        {currency && (
          <Lazy id="money" title="Money" owner={country.id}>
            {() => <Money code={currency.code} name={currency.name} />}
          </Lazy>
        )}
        {country.iso2 && (
          <Lazy id="holidays" title="Next public holidays" owner={country.id}>
            {() => <Holidays iso2={country.iso2} />}
          </Lazy>
        )}

        <Section id="numbers" title="In numbers">
          <Numbers country={country} color={palette.accent} />
        </Section>

        <Lazy id="places" title="World Heritage" owner={country.id}>
          {() => <HeritageList qid={country.qid} onSites={onSites} onLocate={(x) => lookAt(x.lon!, x.lat!, 0.18)} />}
        </Lazy>
        <Lazy id="photos" title="Photographs" owner={country.id}>
          {() => <Photos title={country.wiki} />}
        </Lazy>
        <Section id="land" title="Land and cities">
          <Facts
            rows={[
              ['Highest point', known?.highestPoint ? `${known.highestPoint.name}${known.highestPoint.elevation !== null ? `, ${full(known.highestPoint.elevation)} m` : ''}` : null],
              ['Lowest point', known?.lowestPoint ? `${known.lowestPoint.name}${known.lowestPoint.elevation !== null ? `, ${full(known.lowestPoint.elevation)} m` : ''}` : null],
              ['Drives on the', known?.drivingSide],
            ]}
          />
          {cities.length > 0 && (
            <ul className="rows cities">
              {cities.slice(0, 8).map((c) => (
                <li key={c.n + c.lat}>
                  <button type="button" onClick={() => lookAt(c.lon, c.lat, 0.14)}>
                    {c.n}
                    {c.r && <small>{c.r}</small>}
                  </button>
                  <b>{c.pop > 0 ? compact(c.pop) : ''}</b>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section id="people" title="Leaders and symbols">
          <LiveBlock live={facts} retry={retryFacts} lines={4} empty="Wikidata has no entry for this.">
            {(f) => (
              <>
                {f.leaders.length > 0 && <People people={f.leaders} />}
                <Facts
                  rows={[
                    ['Government', f.government.slice(0, 3).join(', ')],
                    ['Founded', f.inception],
                    ['Motto', f.motto],
                    ['Anthem', f.anthem ? <Anthem key={country.id} name={f.anthem.name} audio={f.anthem.audio} /> : null],
                    ['Human Development Index', f.hdi ? `${f.hdi.value.toFixed(3)}${f.hdi.year ? ` (${f.hdi.year})` : ''}` : null],
                  ]}
                />
                {f.coatOfArms && (
                  <figure className="arms">
                    <img src={f.coatOfArms} alt={`Coat of arms or emblem of ${country.name}`} loading="lazy" />
                  </figure>
                )}
              </>
            )}
          </LiveBlock>
        </Section>

        {country.iso2 && (
          <Lazy id="listen" title="Listen to local radio" owner={country.id}>
            {() => <RadioList iso2={country.iso2} current={station} onPlay={actions.play} />}
          </Lazy>
        )}
        <Lazy id="quakes" title="Recent earthquakes" owner={country.id}>
          {() => <Quakes bbox={around} onQuakes={onQuakes} onLocate={(q) => lookAt(q.lon, q.lat, 0.2)} />}
        </Lazy>
        <Lazy id="story" title="The story" owner={country.id}>
          {() => <Story title={country.wiki} />}
        </Lazy>
        <Lazy id="books" title="Books to read" owner={country.id}>
          {() => <Books name={country.name} />}
        </Lazy>

        {regions.length > 0 && (
          <Section id="regions" title={`${regions.length} states and regions`}>
            <ul className="chips">
              {regions.slice(0, allRegions ? regions.length : 24).map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => actions.openRegion(country.id, r.id)}>
                    {r.name}
                  </button>
                </li>
              ))}
            </ul>
            {regions.length > 24 && (
              <button type="button" className="more" onClick={() => setAllRegions(!allRegions)}>
                {allRegions ? 'Show fewer' : `Show all ${regions.length}`}
              </button>
            )}
          </Section>
        )}
      </div>
    </aside>
  );
});
