import { Search as SearchIcon, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Engine, type Hit } from './globe/Engine';
import type { Marker } from './globe/overlay';
import type { RadioStation, RegionProps } from './lib/types';
import { live } from './live';
import { ComparePanel } from './ui/Compare';
import { loadRegions, useAtlas } from './ui/data';
import { Dossier, type DossierActions } from './ui/Dossier';
import { Credits, Dock, HoverTag, Player, QuizBar, SunDial, ZoomButtons, type HoverInfo, type LayerState, type Quiz } from './ui/Hud';
import { INDICATORS } from './ui/indicators';
import { LensPanel, type LensPaint } from './ui/Lens';
import { RegionPanel } from './ui/RegionPanel';
import { SearchDialog, type Found } from './ui/Search';
import { useMedia } from './ui/util';
import { shapesFromTopology } from './globe/geo';

interface Route {
  country: string | null;
  region: string | null;
  compare: string[];
}

function parseRoute(hash: string): Route {
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  const parts = hash.replace(/^#\/?/, '').split('/').map(decode).filter(Boolean);
  if (parts[0] === 'compare') return { country: null, region: null, compare: (parts[1] ?? '').split(',').filter(Boolean).slice(0, 3) };
  return { country: parts[0] ?? null, region: parts[1] ?? null, compare: [] };
}

function readShortcuts() {
  try {
    return localStorage.getItem('atlas-shortcuts') !== 'off';
  } catch {
    return true;
  }
}

/** Return focus to the map after a control removes itself, so keyboard users keep their place. */
const focusMap = () => window.setTimeout(() => {
  if (!document.activeElement || document.activeElement === document.body) {
    document.querySelector<HTMLElement>('.globe-canvas')?.focus({ preventScroll: true });
  }
}, 0);

const hashOf = (r: Route) =>
  r.compare.length
    ? `#/compare/${r.compare.join(',')}`
    : r.country
      ? `#/${[r.country, r.region].filter(Boolean).map((s) => encodeURIComponent(s as string)).join('/')}`
      : '';

export function App() {
  const { atlas, error: dataError } = useAtlas();
  const stage = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine | null>(null);
  const tag = useRef<HTMLDivElement>(null);
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);

  const [route, setRouteState] = useState<Route>(() => parseRoute(window.location.hash));
  const [flat, setFlat] = useState(false);
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const cityTimer = useRef(0);
  const framed = useRef('');
  const [hover, setHover] = useState<HoverInfo | null>(null);
  const [layers, setLayers] = useState<LayerState>({
    atlas: false,
    clouds: true,
    quakes: false,
    events: false,
    iss: false,
    motion: true,
    shortcuts: readShortcuts(),
  });
  const [lens, setLens] = useState<string | null>(null);
  const [dial, setDial] = useState(false);
  const [station, setStation] = useState<RadioStation | null>(null);
  const [regions, setRegions] = useState<RegionProps[]>([]);
  const [groups, setGroups] = useState<Record<string, Marker[]>>({});
  const [note, setNote] = useState<Marker | null>(null);
  const [quiz, setQuiz] = useState<Quiz | null>(null);
  const [touched, setTouched] = useState(false);
  const [spoken, setSpoken] = useState('');
  const narrow = useMedia('(max-width: 800px)');

  const country = route.country ? (atlas.byId.get(route.country) ?? null) : null;
  const region = country && route.region ? (regions.find((r) => r.id === route.region) ?? null) : null;
  const comparing = route.compare.length > 0;

  const go = useCallback((next: Partial<Route>) => {
    const r: Route = { country: null, region: null, compare: [], ...next };
    const hash = hashOf(r);
    if (hash !== window.location.hash) window.history.pushState(null, '', hash || window.location.pathname + window.location.search);
    setRouteState(r);
  }, []);

  useEffect(() => {
    const sync = () => setRouteState(parseRoute(window.location.hash));
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => {
      window.removeEventListener('popstate', sync);
      window.removeEventListener('hashchange', sync);
    };
  }, []);

  const openCountry = useCallback(
    (id: string) => {
      setTouched(true);
      setLens(null);
      setNote(null);
      go({ country: id });
    },
    [go],
  );
  const openRegion = useCallback(
    (countryId: string, regionId: string) => {
      setTouched(true);
      setLens(null);
      go({ country: countryId, region: regionId });
    },
    [go],
  );
  const close = useCallback(() => {
    go({});
    engine.current?.home();
    focusMap();
  }, [go]);

  /* ---------------- quiz ---------------- */

  const nextTarget = useCallback(
    (score: number, round: number, message = '') => {
      const pool = atlas.countries.filter((c) => c.independent && (c.area ?? 0) > 30000);
      if (!pool.length) return;
      setQuiz({ target: pool[Math.floor(Math.random() * pool.length)], score, round, note: message, misses: 0 });
    },
    [atlas.countries],
  );

  /* ---------------- engine ---------------- */

  const handlers = useRef<{
    hover: (h: Hit | null, x: number, y: number) => void;
    select: (h: Hit | null) => void;
    centre: (h: Hit | null, x: number, y: number) => void;
  }>({ hover: () => undefined, select: () => undefined, centre: () => undefined });

  handlers.current.hover = (hit, x, y) => {
    let info: HoverInfo | null = null;
    if (hit?.marker) {
      info = { title: hit.marker.title, detail: hit.marker.detail ?? 'Tap for more', iso2: '', zone: '' };
    } else if (hit) {
      const c = hit.country ? atlas.byId.get(hit.country.props.id) : null;
      if (quiz) info = null;
      else if (hit.region) {
        info = {
          title: hit.region.props.name,
          detail: [hit.region.props.local !== hit.region.props.name ? hit.region.props.local : '', hit.region.props.type].filter(Boolean).join(' · '),
          iso2: country?.iso2 ?? '',
          zone: '',
        };
      } else if (hit.country) {
        info = {
          title: c?.name ?? hit.country.props.name,
          detail: lens ? (painted.current?.get(hit.country.props.id)?.label ?? 'No data') : (c?.capital[0] ?? c?.subregion ?? ''),
          iso2: c?.iso2 ?? '',
          zone: lens ? '' : (c?.timezones[0] ?? ''),
        };
      }
    }
    setHover((prev) => (prev?.title === info?.title && prev?.detail === info?.detail ? prev : info));
    const el = tag.current;
    if (el && info) {
      const flipX = x > window.innerWidth - 260;
      const flipY = y > window.innerHeight - 110;
      el.style.transform = `translate(${flipX ? x - el.offsetWidth - 14 : x + 16}px, ${flipY ? y - 76 : y + 18}px)`;
    }
  };

  handlers.current.centre = (hit, x, y) => {
    // The quiz asks you to find the place yourself, so nothing is named there.
    if (quiz) return;
    handlers.current.hover(hit, x, y);
    const name = hit?.marker?.title ?? hit?.region?.props.name ?? (hit?.country && (atlas.byId.get(hit.country.props.id)?.name ?? hit.country.props.name));
    setSpoken(name ? `Under the crosshair: ${name}` : 'Under the crosshair: open sea');
  };

  handlers.current.select = (hit) => {
    setHover(null);
    setTouched(true);
    if (hit?.marker) {
      setNote(hit.marker);
      return;
    }
    setNote(null);
    const picked = hit?.country?.props.id ?? null;
    if (quiz) {
      if (!picked) return;
      if (picked === quiz.target.id) {
        engine.current?.frameBounds(quiz.target.bbox);
        nextTarget(quiz.score + 1, quiz.round + 1, `Right, that was ${quiz.target.name}.`);
      } else {
        const misses = quiz.misses + 1;
        const wrong = atlas.byId.get(picked)?.name ?? 'somewhere else';
        if (misses >= 3) {
          engine.current?.frameBounds(quiz.target.bbox);
          nextTarget(quiz.score, quiz.round + 1, `That was ${wrong}. ${quiz.target.name} is where the map just went.`);
        } else {
          setQuiz({ ...quiz, misses, note: `That’s ${wrong}. ${3 - misses} ${3 - misses === 1 ? 'try' : 'tries'} left.` });
        }
      }
      return;
    }
    if (comparing && picked && route.compare.length < 3) {
      go({ compare: [...new Set([...route.compare, picked])] });
      return;
    }
    if (hit?.region && country) openRegion(country.id, hit.region.props.id);
    else if (picked) openCountry(picked);
    else if (country && !comparing) close();
  };

  useEffect(() => {
    if (!stage.current) return;
    let instance: Engine;
    try {
      instance = new Engine(stage.current, {
        hover: (h, x, y) => handlers.current.hover(h, x, y),
        select: (h) => handlers.current.select(h),
        centre: (h, x, y) => handlers.current.centre(h, x, y),
      });
    } catch (e) {
      setEngineError(e instanceof Error ? e.message : 'WebGL is not available.');
      return;
    }
    engine.current = instance;
    if (import.meta.env.DEV) (window as unknown as { atlas: Engine }).atlas = instance;
    instance.load(setProgress).then(
      () => setReady(true),
      (e: Error) => setEngineError(e.message),
    );
    return () => {
      engine.current = null;
      instance.dispose();
      setReady(false);
    };
  }, []);

  /* ---------------- keep the engine in step with state ---------------- */

  const panelOpen = !!country || comparing;

  useEffect(() => {
    engine.current?.setInsets(
      narrow
        ? { top: 64, bottom: panelOpen ? window.innerHeight * 0.48 : lens ? window.innerHeight * 0.4 : 90 }
        : { top: 56, right: panelOpen ? Math.min(480, window.innerWidth * 0.42) : 0, left: lens ? 340 : 0, bottom: 40 },
    );
  }, [panelOpen, lens, narrow, ready]);

  useEffect(() => {
    const e = engine.current;
    if (!ready || !e) return;
    setRegions([]);
    e.setRegions(null);
    if (!country) return;
    let alive = true;
    if (country.hasAdmin1) {
      loadRegions(`data/admin1/${country.id}.topo.json`).then(
        (topo) => {
          if (!alive) return;
          e.setRegions(topo);
          setRegions(shapesFromTopology<RegionProps>(topo, 'regions').map((s) => s.props).sort((a, b) => a.name.localeCompare(b.name)));
        },
        () => undefined,
      );
    }
    return () => {
      alive = false;
    };
  }, [country, ready]);

  const lastCompared = route.compare.at(-1) ?? null;
  useEffect(() => {
    if (ready) engine.current?.selectCountry(comparing ? lastCompared : (country?.id ?? null));
  }, [country, comparing, lastCompared, ready]);

  // Frame after the panel insets are known.
  useEffect(() => {
    const e = engine.current;
    if (!ready || !e || !country) {
      framed.current = '';
      return;
    }
    const key = `${country.id}/${route.region ?? ''}`;
    // Selection is re-applied whenever the state shapes change; the camera moves only for a new place.
    if (route.region) {
      if (e.selectRegion(route.region) && framed.current !== key) {
        framed.current = key;
        e.frameRegion(route.region);
      }
    } else {
      e.selectRegion(null);
      if (framed.current !== key) {
        framed.current = key;
        e.frameBounds(country.bbox);
      }
    }
  }, [country, route.region, regions, ready]);

  useEffect(() => {
    if (ready && comparing) engine.current?.home();
  }, [comparing, route.compare, ready]);

  // Opening a place by any route (dock, search, back button) ends the game and the data view.
  useEffect(() => {
    if (!route.country && !route.compare.length) return;
    setQuiz(null);
    setLens(null);
  }, [route]);

  useEffect(() => {
    const e = engine.current;
    if (!ready || !e) return;
    const near = country ? atlas.places.filter((p) => p.c === country.id).slice(0, 40) : atlas.places.filter((p) => p.cap).slice(0, 200);
    e.setCities(near.map((p) => ({ lon: p.lon, lat: p.lat, text: p.n, size: 0, kind: p.cap ? ('capital' as const) : ('city' as const) })));
  }, [atlas.places, country, ready]);

  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const markers = Object.values(groups).flat();
    if (country?.capitalLatLng && !region) {
      markers.push({
        id: 'capital',
        lat: country.capitalLatLng[0],
        lon: country.capitalLatLng[1],
        kind: 'capital',
        title: country.capital[0],
        detail: `Capital of ${country.name}`,
      });
    }
    e.setMarkers(markers);
    e.setArcs(
      country?.capitalLatLng && !region
        ? country.borders.flatMap((id) => {
            const other = atlas.byId.get(id)?.capitalLatLng;
            return other
              ? [{ from: [country.capitalLatLng![1], country.capitalLatLng![0]] as [number, number], to: [other[1], other[0]] as [number, number] }]
              : [];
          })
        : [],
    );
  }, [groups, country, region, atlas.byId, ready]);

  const setGroup = useCallback((group: string, markers: Marker[]) => {
    setGroups((g) => (!markers.length && !g[group]?.length ? g : { ...g, [group]: markers }));
  }, []);

  useEffect(() => engine.current?.setStyle(layers.atlas ? 'atlas' : 'satellite'), [layers.atlas, ready]);
  useEffect(() => engine.current?.setClouds(layers.clouds), [layers.clouds, ready]);
  useEffect(() => engine.current?.setMotion(layers.motion), [layers.motion, ready]);
  useEffect(() => {
    try {
      localStorage.setItem('atlas-shortcuts', layers.shortcuts ? 'on' : 'off');
    } catch {
      /* storage can be unavailable; the setting then lasts for this visit */
    }
  }, [layers.shortcuts]);
  // Names on the map would give the game away.
  const playing = !!quiz;
  useEffect(() => engine.current?.setNames(!playing), [playing, ready]);

  useEffect(() => {
    if (!layers.quakes) return;
    const c = new AbortController();
    live.quakes(undefined, { signal: c.signal }).then(
      (r) =>
        setGroup(
          'world-quakes',
          (r.data ?? []).map((q) => ({ id: q.id, lat: q.lat, lon: q.lon, kind: 'quake', weight: q.mag, title: `Magnitude ${q.mag.toFixed(1)}`, detail: q.place, url: q.url })),
        ),
      () => undefined,
    );
    return () => {
      c.abort();
      setGroup('world-quakes', []);
    };
  }, [layers.quakes, setGroup]);

  useEffect(() => {
    if (!layers.events) return;
    const c = new AbortController();
    live.naturalEvents({ signal: c.signal }).then(
      (r) => setGroup('events', (r.data ?? []).map((x) => ({ id: x.id, lat: x.lat, lon: x.lon, kind: 'event', title: x.title, detail: x.category, url: x.url }))),
      () => undefined,
    );
    return () => {
      c.abort();
      setGroup('events', []);
    };
  }, [layers.events, setGroup]);

  useEffect(() => {
    if (!layers.iss) return;
    const c = new AbortController();
    let first = true;
    const poll = () =>
      live.issPosition({ signal: c.signal }).then(
        (r) => {
          const p = r.data;
          if (!p) return;
          setGroup('iss', [
            {
              id: 'iss',
              lat: p.lat,
              lon: p.lon,
              kind: 'iss',
              title: 'International Space Station',
              detail: `${Math.round(p.altitudeKm)} km up, ${Math.round(p.velocityKmh).toLocaleString()} km/h`,
              url: r.source.url,
            },
          ]);
          if (first) engine.current?.lookAt(p.lon, p.lat);
          first = false;
        },
        () => undefined,
      );
    void poll();
    const id = window.setInterval(() => void poll(), 6000);
    return () => {
      c.abort();
      window.clearInterval(id);
      setGroup('iss', []);
    };
  }, [layers.iss, setGroup]);

  const setSun = useCallback((date: Date | null) => engine.current?.setSunTime(date), []);

  const painted = useRef<LensPaint | null>(null);
  const paint = useCallback((p: LensPaint | null) => {
    painted.current = p;
    engine.current?.setLens(p);
  }, []);

  const shapeOf = useCallback((id: string) => engine.current?.countryShape(id) ?? null, []);
  const removeCompared = useCallback((id: string) => go({ compare: route.compare.filter((x) => x !== id) }), [go, route.compare]);
  const addCompared = useCallback(() => {
    setAdding(true);
    setSearching(true);
  }, []);
  const closeLens = useCallback(() => {
    setLens(null);
    focusMap();
  }, []);
  const countryId = route.country;
  const backToCountry = useCallback(() => go({ country: countryId }), [go, countryId]);
  const cities = useMemo(() => (country ? atlas.places.filter((p) => p.c === country.id) : []), [atlas.places, country]);

  const setShape = useCallback((toFlat: boolean) => {
    setFlat(toFlat);
    engine.current?.setMorph(toFlat ? 1 : 0);
  }, []);

  /* ---------------- keyboard and title ---------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName);
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing && layers.shortcuts)) {
        e.preventDefault();
        setSearching(true);
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        if (note) setNote(null);
        else if (quiz) setQuiz(null);
        else if (lens) setLens(null);
        else if (route.region) go({ country: route.country });
        else if (panelOpen) close();
        focusMap();
      }
      if (e.key === 'm' && layers.shortcuts) setShape(!flat);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [note, quiz, lens, route, panelOpen, flat, go, close, setShape, layers.shortcuts]);

  useEffect(() => {
    const name = region?.name ?? country?.name;
    document.title = name ? `${name} · World Explorer` : 'World Explorer — a living atlas';
  }, [country, region]);

  /* ---------------- actions for panels ---------------- */

  const actions: DossierActions = useMemo(
    () => ({
      close,
      openCountry,
      openRegion,
      compare: (id) => go({ compare: [id] }),
      lookAt: (lon, lat, alt) => engine.current?.lookAt(lon, lat, alt),
      setMarkers: setGroup,
      play: setStation,
    }),
    [close, openCountry, openRegion, go, setGroup],
  );

  const pick = (found: Found) => {
    if (adding && found.kind === 'country') {
      setAdding(false);
      go({ compare: [...new Set([...route.compare, found.id])].slice(0, 3) });
      return;
    }
    if (found.kind === 'country') openCountry(found.id);
    else if (found.kind === 'region') openRegion(found.country, found.id);
    else {
      openCountry(found.country);
      // Let the country framing start, then go on down to the city.
      window.clearTimeout(cityTimer.current);
      cityTimer.current = window.setTimeout(() => {
        engine.current?.lookAt(found.lon, found.lat, 0.12);
        setGroup('city', [{ id: 'city', lat: found.lat, lon: found.lon, kind: 'capital', title: found.name }]);
      }, 700);
    }
  };

  useEffect(() => {
    setGroup('city', []);
    return () => window.clearTimeout(cityTimer.current);
  }, [route.country, setGroup]);

  const surprise = () => {
    const pool = atlas.countries.filter((c) => c.independent && c.id !== route.country);
    if (pool.length) openCountry(pool[Math.floor(Math.random() * pool.length)].id);
  };

  const failure = engineError ?? dataError;

  return (
    <main className={`app${panelOpen ? ' with-panel' : ''}${lens ? ' with-lens' : ''}`}>
      <h1 className="sr">World Explorer: an interactive atlas of countries and states</h1>
      <div ref={stage} className="stage" />

      <header className="topbar">
        <button type="button" className="brand" onClick={close}>
          <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden>
            <circle cx="16" cy="16" r="13" fill="#2f6fd6" />
            <path d="M16 3a13 13 0 0 1 0 26c5-4 7-8 7-13S21 7 16 3Z" fill="#071333" />
            <circle cx="16" cy="16" r="13" fill="none" stroke="#ffb547" strokeWidth="1.6" />
          </svg>
          <span>World Explorer</span>
        </button>
        <button type="button" className="searchbar" onClick={() => setSearching(true)}>
          <SearchIcon size={17} aria-hidden />
          <span>Search a country, state or city</span>
          <kbd aria-hidden>/</kbd>
        </button>
      </header>

      {!touched && ready && !country && !comparing && !lens && !dial && (
        <p className="hint">
          <b>The planet, as lit right now.</b>
          Point at a place to name it. Tap it to read everything about it.
        </p>
      )}

      {!panelOpen && <Credits />}

      <HoverTag ref={tag} info={hover} />
      <p className="sr" role="status">
        {spoken}
      </p>
      {/* Pins are drawn on a canvas; these give the same things to keyboard and screen reader users. */}
      <ul className="marker-list" aria-label="Pins on the map">
        {Object.values(groups)
          .flat()
          .slice(0, 40)
          .map((m) => (
            <li key={`${m.kind}:${m.id}`}>
              <button
                type="button"
                onClick={() => {
                  setNote(m);
                  engine.current?.lookAt(m.lon, m.lat);
                }}
              >
                {m.title}
                {m.detail ? `, ${m.detail}` : ''}
              </button>
            </li>
          ))}
      </ul>

      {!quiz && !lens && !(narrow && panelOpen) && (
        <ZoomButtons onZoom={(f) => engine.current?.zoomBy(f)} onHome={() => engine.current?.home()} />
      )}

      <Dock
        flat={flat}
        onFlat={setShape}
        lensOn={!!lens}
        onLens={() => {
          if (lens) setLens(null);
          else {
            go({});
            setQuiz(null);
            setDial(false);
            engine.current?.home();
            setLens(INDICATORS[0].code);
          }
        }}
        layers={layers}
        onLayers={setLayers}
        dialOn={dial}
        onDial={() => setDial((d) => !d)}
        onIndia={() => openCountry('IND')}
        onRandom={surprise}
        quizOn={!!quiz}
        onQuiz={() => {
          if (quiz) setQuiz(null);
          else {
            go({});
            setLens(null);
            setTouched(true);
            engine.current?.home();
            nextTarget(0, 0);
          }
        }}
      />

      {dial && (
        <SunDial
          onSun={setSun}
          onClose={() => {
            setDial(false);
            focusMap();
          }}
        />
      )}
      {quiz && (
        <QuizBar
          quiz={quiz}
          onSkip={() => nextTarget(quiz.score, quiz.round + 1, `That one was ${quiz.target.name}.`)}
          onClose={() => {
            setQuiz(null);
            focusMap();
          }}
        />
      )}

      {lens && atlas.countries.length > 0 && (
        <LensPanel
          code={lens}
          countries={atlas.countries}
          onCode={setLens}
          onPaint={paint}
          onPick={openCountry}
          onClose={closeLens}
        />
      )}

      {note && (
        <div className="note" role="status">
          <span>
            <b>{note.title}</b>
            <small>{note.detail}</small>
          </span>
          {note.url && (
            <a className="pill dark" href={note.url} target="_blank" rel="noreferrer">
              Details
            </a>
          )}
          <button
            type="button"
            className="icon"
            aria-label="Dismiss"
            onClick={() => {
              setNote(null);
              focusMap();
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {comparing && (
        <ComparePanel
          ids={route.compare}
          byId={atlas.byId}
          shapeOf={shapeOf}
          ready={ready}
          onRemove={removeCompared}
          onAdd={addCompared}
          onClose={close}
        />
      )}
      {country && !region && (
        <Dossier
          country={country}
          shape={ready ? (engine.current?.countryShape(country.id) ?? null) : null}
          byId={atlas.byId}
          regions={regions}
          cities={cities}
          station={station}
          actions={actions}
        />
      )}
      {country && region && (
        <RegionPanel country={country} region={region} onBack={backToCountry} onClose={close} />
      )}

      {station && (
        <Player
          station={station}
          onStop={() => {
            setStation(null);
            focusMap();
          }}
        />
      )}

      <SearchDialog
        atlas={atlas}
        open={searching}
        onClose={() => {
          setSearching(false);
          setAdding(false);
        }}
        onPick={pick}
      />

      {!ready && !failure && (
        <div className="boot" role="status">
          <svg viewBox="0 0 100 100" aria-hidden>
            <circle cx="50" cy="50" r="34" />
            <ellipse cx="50" cy="50" rx="17" ry="34" />
            <path d="M16 50h68M22 33h56M22 67h56" />
          </svg>
          <p>Lighting up the planet… {Math.round(progress * 100)}%</p>
          <i style={{ transform: `scaleX(${progress})` }} />
        </div>
      )}
      {failure && (
        <div className="boot failed" role="alert">
          <p>
            The globe couldn’t start: {failure}
            <br />
            Search still works, and this page works best in a browser with WebGL 2.
          </p>
          <button type="button" className="pill dark" onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      )}
    </main>
  );
}
