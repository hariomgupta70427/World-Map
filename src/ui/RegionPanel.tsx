import { ArrowLeft, Check, Link2, X } from 'lucide-react';
import { memo, useEffect, useRef } from 'react';
import type { Country, RegionProps } from '../lib/types';
import { live } from '../live';
import { useCopyLink, useSheet } from './Dossier';
import { useFlagPalette } from './flag';
import { Facts, LiveBlock, Section } from './parts';
import { Lazy, People, Photos, populationLine, Story, WeatherBlock } from './sections';
import { full, useLive } from './util';

function Districts({ qid }: { qid: string }) {
  const [districts, retry] = useLive(`d:${qid}`, (o) => live.districts(qid, o));
  return (
    <LiveBlock live={districts} retry={retry} lines={3} isEmpty={(d) => !d.length} empty="Wikidata lists no districts here.">
      {(list) => (
        <>
          <p className="lede">{list.length} listed today.</p>
          <ul className="chips">
            {list.map((d) => (
              <li key={d.qid}>
                <a className="chip" href={d.url} target="_blank" rel="noreferrer">
                  {d.name}
                </a>
              </li>
            ))}
          </ul>
        </>
      )}
    </LiveBlock>
  );
}

export const RegionPanel = memo(function RegionPanel({
  country,
  region,
  onBack,
  onClose,
}: {
  country: Country;
  region: RegionProps;
  onBack: () => void;
  onClose: () => void;
}) {
  const palette = useFlagPalette(country.iso2);
  const sheet = useSheet();
  const [copied, copy] = useCopyLink();
  const scroller = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Bundled titles are best guesses; ask Wikidata which article this item really is.
  const [linked] = useLive(region.qid ? `wt:${region.qid}` : null, (o) => live.wikiTitle(region.qid, o));
  const guess = region.wiki || `${region.name}, ${country.name}`;
  const title =
    !region.qid || linked.state === 'error' ? guess : linked.state === 'ready' ? (linked.value.data ?? guess) : null;

  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [region.id]);

  const [summary, retrySummary] = useLive(title ? `sum:${title}` : null, (o) => live.wikiSummary(title!, o));
  const [facts, retryFacts] = useLive(region.qid ? `rf:${region.qid}` : null, (o) => live.regionFacts(region.qid, o));
  const known = facts.state === 'ready' ? facts.value.data : null;
  // The article's lead image is often a locator map, so fall back to its first photograph.
  const [images] = useLive(title ? `img:${title}` : null, (o) => live.wikiImages(title!, o));
  const picture =
    (summary.state === 'ready' ? summary.value.data?.image : null) ?? (images.state === 'ready' ? images.value.data?.[0]?.thumb : null);

  return (
    <aside
      className={`dossier${sheet.tall ? ' tall' : ''}`}
      style={{ '--accent': palette.accent, '--wash': palette.wash } as React.CSSProperties}
      aria-label={`${region.name}: details`}
    >
      <button type="button" className="grip" aria-label={sheet.tall ? 'Shrink panel' : 'Expand panel'} {...sheet.grip}>
        <i />
      </button>
      <button type="button" className="icon close" aria-label="Close" onClick={onClose}>
        <X size={18} />
      </button>
      <div className="scroll" ref={scroller}>
        <header className="hero region" key={region.id}>
          <button type="button" className="back" onClick={onBack}>
            <ArrowLeft size={15} aria-hidden /> {country.name}
          </button>
          {picture && <img className="hero-photo" src={picture} alt="" />}
          <h2 ref={heading} tabIndex={-1} style={{ '--len': region.name.length } as React.CSSProperties}>
            {region.name}
          </h2>
          {region.local && region.local !== region.name && <p className="native">{region.local}</p>}
          <p className="sub">{[region.type, country.name].filter(Boolean).join(' of ')}</p>
          <div className="actions">
            <button type="button" className="pill" onClick={copy}>
              {copied ? <Check size={15} aria-hidden /> : <Link2 size={15} aria-hidden />} {copied ? 'Copied' : 'Copy link'}
            </button>
          </div>
        </header>

        <Section id="about" title={`About ${region.name}`}>
          <LiveBlock live={summary} retry={retrySummary} lines={5} empty="No article found for this region.">
            {(s) => <p className="summary">{s.extract}</p>}
          </LiveBlock>
          <Facts
            rows={[
              ['Capital', region.capital || known?.capital],
              [
                'Population',
                known?.population ? `${populationLine(known.population.value)}${known.population.year ? `, counted ${known.population.year}` : ''}` : null,
              ],
              ['Area', known?.area ? `${full(known.area)} km²` : null],
              ['People per km²', known?.population && known.area ? full(known.population.value / known.area, 1) : null],
              ['Languages', known?.languages.join(', ')],
              ['Formed', known?.inception],
              ['Code', region.id.includes('-') ? region.id : null],
            ]}
          />
        </Section>

        {region.qid && (
          <Section id="people" title="Who runs it">
            <LiveBlock live={facts} retry={retryFacts} lines={3} empty="No leader recorded." isEmpty={(f) => !f.leaders.length && !f.coatOfArms}>
              {(f) => (
                <>
                  <People
                    people={f.leaders.map((p) =>
                      p.role === 'Head of state' ? { ...p, role: country.id === 'IND' ? 'Governor' : 'Head of the region' } : p,
                    )}
                  />
                  {f.coatOfArms && (
                    <figure className="arms">
                      <img src={f.coatOfArms} alt={`Emblem of ${region.name}`} loading="lazy" />
                    </figure>
                  )}
                </>
              )}
            </LiveBlock>
          </Section>
        )}

        <Lazy id="weather" title={`Weather in ${region.capital || region.name}`} owner={region.id}>
          {() => <WeatherBlock lat={region.lat} lon={region.lon} place={region.capital || region.name} />}
        </Lazy>

        {country.id === 'IND' && region.qid && (
          <Lazy id="districts" title="Districts" owner={region.id}>
            {() => <Districts qid={region.qid} />}
          </Lazy>
        )}

        {title && (
          <>
            <Lazy id="photos" title="Photographs" owner={region.id}>
              {() => <Photos title={title} />}
            </Lazy>
            <Lazy id="story" title="The story" owner={region.id}>
              {() => <Story title={title} />}
            </Lazy>
          </>
        )}
      </div>
    </aside>
  );
});
