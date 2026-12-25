/** The controls that float over the map: dock, layers, sun dial, hover tag, radio player, quiz. */
import {
  ChartNoAxesColumn,
  Clock3,
  Crosshair,
  Dices,
  Globe2,
  Home,
  Layers,
  Map as MapIcon,
  MapPin,
  Minus,
  Plus,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { forwardRef, useEffect, useRef, useState, type ReactNode } from 'react';
import { subsolarPoint } from '../globe/math';
import type { Country, RadioStation } from '../lib/types';
import { flagUrl, localTime, useNow } from './util';

/* ------------------------------------------------------------------ hover */

export interface HoverInfo {
  title: string;
  detail: string;
  iso2: string;
  zone: string;
}

/** Positioned imperatively by the app so it tracks the pointer without re-rendering. */
export const HoverTag = forwardRef<HTMLDivElement, { info: HoverInfo | null }>(function HoverTag({ info }, ref) {
  return (
    <div ref={ref} className={`hovertag${info ? ' on' : ''}`} aria-hidden>
      {info && (
        <>
          {info.iso2 && <img src={flagUrl(info.iso2, 80)} alt="" />}
          <span>
            {/* Keyed so the name's width animation replays for every new place. */}
            <b key={info.title}>{info.title}</b>
            <small>
              {info.detail}
              {info.zone ? ` · ${localTime(info.zone, new Date())}` : ''}
            </small>
          </span>
        </>
      )}
    </div>
  );
});

/* ------------------------------------------------------------------ dock */

export interface LayerState {
  atlas: boolean;
  clouds: boolean;
  quakes: boolean;
  events: boolean;
  iss: boolean;
  motion: boolean;
  shortcuts: boolean;
}

function DockButton({
  label,
  pressed,
  expanded,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  expanded?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className="dock-btn" aria-pressed={pressed} aria-expanded={expanded} aria-label={label} onClick={onClick}>
      {children}
      <span>{label}</span>
    </button>
  );
}

export function Dock({
  flat,
  onFlat,
  lensOn,
  onLens,
  layers,
  onLayers,
  dialOn,
  onDial,
  onIndia,
  onRandom,
  quizOn,
  onQuiz,
}: {
  flat: boolean;
  onFlat: (flat: boolean) => void;
  lensOn: boolean;
  onLens: () => void;
  layers: LayerState;
  onLayers: (l: LayerState) => void;
  dialOn: boolean;
  onDial: () => void;
  onIndia: () => void;
  onRandom: () => void;
  quizOn: boolean;
  onQuiz: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const out = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) setMenu(false);
    };
    // Captured so that one Escape closes only the popover, not the panel behind it.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setMenu(false);
      wrap.current?.querySelector('button')?.focus();
    };
    window.addEventListener('pointerdown', out);
    window.addEventListener('keydown', escape, true);
    return () => {
      window.removeEventListener('pointerdown', out);
      window.removeEventListener('keydown', escape, true);
    };
  }, [menu]);
  const rows: [keyof LayerState, string, string][] = [
    ['atlas', 'Political colours', 'Flat country colours instead of the satellite view'],
    ['clouds', 'Clouds', 'Shown on the globe when zoomed out'],
    ['quakes', 'Earthquakes', 'Magnitude 4+, past 24 hours'],
    ['events', 'Storms, fires, volcanoes', 'Open events tracked by NASA EONET'],
    ['iss', 'Space station', 'Where the ISS is right now'],
    ['motion', 'Animation', 'Slow spin, pulses and moving lines'],
    ['shortcuts', 'Single-key shortcuts', '/ to search, M to unroll the map'],
  ];
  return (
    <nav className="dock" aria-label="Map controls">
      <div className="segment" role="group" aria-label="Shape of the map">
        <button type="button" aria-pressed={!flat} onClick={() => onFlat(false)}>
          <Globe2 size={17} aria-hidden /> Globe
        </button>
        <button type="button" aria-pressed={flat} onClick={() => onFlat(true)}>
          <MapIcon size={17} aria-hidden /> Flat map
        </button>
      </div>
      <DockButton label="India" onClick={onIndia}>
        <MapPin size={18} aria-hidden />
      </DockButton>
      <DockButton label="Data" pressed={lensOn} onClick={onLens}>
        <ChartNoAxesColumn size={18} aria-hidden />
      </DockButton>
      <div ref={wrap} className="dock-menu">
        <DockButton label="Layers" expanded={menu} onClick={() => setMenu(!menu)}>
          <Layers size={18} aria-hidden />
        </DockButton>
        {menu && (
          <div className="popover" role="group" aria-label="Layers">
            {rows.map(([key, name, hint]) => (
              <label key={key}>
                <input type="checkbox" checked={layers[key]} onChange={(e) => onLayers({ ...layers, [key]: e.target.checked })} />
                <span>
                  {name}
                  <small>{hint}</small>
                </span>
              </label>
            ))}
          </div>
        )}
      </div>
      <DockButton label="Sun" pressed={dialOn} onClick={onDial}>
        <Clock3 size={18} aria-hidden />
      </DockButton>
      <DockButton label="Surprise" onClick={onRandom}>
        <Dices size={18} aria-hidden />
      </DockButton>
      <DockButton label="Find it" pressed={quizOn} onClick={onQuiz}>
        <Crosshair size={18} aria-hidden />
      </DockButton>
    </nav>
  );
}

export function ZoomButtons({ onZoom, onHome }: { onZoom: (factor: number) => void; onHome: () => void }) {
  return (
    <div className="zoom" role="group" aria-label="Zoom">
      <button type="button" aria-label="Zoom in" onClick={() => onZoom(0.66)}>
        <Plus size={18} />
      </button>
      <button type="button" aria-label="Zoom out" onClick={() => onZoom(1.5)}>
        <Minus size={18} />
      </button>
      <button type="button" aria-label="Show the whole world" onClick={onHome}>
        <Home size={17} />
      </button>
    </div>
  );
}

/* ------------------------------------------------------------------ sun dial */

/** Scrub through 24 hours and watch night sweep the planet. */
export function SunDial({ onSun, onClose }: { onSun: (date: Date | null) => void; onClose: () => void }) {
  const [offset, setOffset] = useState(0);
  const now = useNow(30000);
  const at = new Date(now.getTime() + offset * 3600000);
  const sun = subsolarPoint(at);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    onSun(offset ? new Date(Date.now() + offset * 3600000) : null);
  }, [offset, onSun]);
  // Closing the dial returns the planet to the present.
  useEffect(() => () => onSun(null), [onSun]);

  useEffect(() => {
    if (!playing) return;
    // Twenty steps a second reads as continuous for a shadow this slow.
    const id = window.setInterval(() => setOffset((v) => (v + 0.15 > 12 ? v + 0.15 - 24 : v + 0.15)), 50);
    return () => window.clearInterval(id);
  }, [playing]);

  const time = (zone?: string) => at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', ...(zone ? { timeZone: zone } : {}) });
  const lon = `${Math.abs(sun.lon).toFixed(0)}° ${sun.lon >= 0 ? 'E' : 'W'}`;
  const lat = `${Math.abs(sun.lat).toFixed(1)}° ${sun.lat >= 0 ? 'N' : 'S'}`;

  return (
    <section className="sundial" aria-label="Time of day">
      <header>
        <h2>
          {time()} <small>your time</small>
        </h2>
        <button type="button" className="icon" aria-label="Close and return to the present" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <input
        type="range"
        min={-12}
        max={12}
        step={0.25}
        value={offset}
        aria-label="Hours from now"
        aria-valuetext={`${time()}, ${offset >= 0 ? '+' : ''}${offset.toFixed(1)} hours from now`}
        onChange={(e) => {
          setPlaying(false);
          setOffset(Number(e.target.value));
        }}
      />
      <p>
        India {time('Asia/Kolkata')} · London {time('Europe/London')} · New York {time('America/New_York')} · Tokyo {time('Asia/Tokyo')}
      </p>
      <p>
        The sun is overhead at {lat}, {lon}.
      </p>
      <div className="sundial-actions">
        <button type="button" className="pill dark" onClick={() => setPlaying(!playing)}>
          {playing ? 'Pause' : 'Play a day'}
        </button>
        <button
          type="button"
          className="pill dark"
          onClick={() => {
            setPlaying(false);
            setOffset(0);
          }}
        >
          Now
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ radio */

export function Player({ station, onStop }: { station: RadioStation; onStop: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [state, setState] = useState<'loading' | 'playing' | 'failed'>('loading');
  useEffect(() => {
    setState('loading');
    audio.current?.play().catch(() => setState('failed'));
  }, [station.id]);
  return (
    <div className="player" role="group" aria-label="Radio">
      {state === 'playing' ? (
        <span className="bars" aria-hidden>
          <i />
          <i />
          <i />
        </span>
      ) : (
        <Volume2 size={16} aria-hidden />
      )}
      <span role="status">
        <b>{station.name}</b>
        <small>{state === 'failed' ? 'This station isn’t answering. Try another.' : state === 'loading' ? 'Tuning in…' : 'Live'}</small>
      </span>
      <button type="button" className="icon" aria-label="Stop radio" onClick={onStop}>
        <Square size={14} />
      </button>
      <audio
        ref={audio}
        src={station.url}
        onPlaying={() => setState('playing')}
        onWaiting={() => setState('loading')}
        onError={() => setState('failed')}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ find-it game */

export interface Quiz {
  target: Country;
  score: number;
  round: number;
  note: string;
  /** Wrong guesses this round. */
  misses: number;
}

export function QuizBar({ quiz, onSkip, onClose }: { quiz: Quiz; onSkip: () => void; onClose: () => void }) {
  return (
    <section className="quiz" aria-label="Find the country">
      {quiz.target.iso2 && <img src={flagUrl(quiz.target.iso2, 80)} alt="" />}
      <div role="status">
        <h2>Find {quiz.target.name}</h2>
        <p>{quiz.note || 'Tap it on the map.'}</p>
      </div>
      <b>
        {quiz.score}/{quiz.round}
      </b>
      <button type="button" className="pill dark" onClick={onSkip}>
        Skip
      </button>
      <button type="button" className="icon" aria-label="End the game" onClick={onClose}>
        <X size={16} />
      </button>
    </section>
  );
}

/* ------------------------------------------------------------------ credits */

export function Credits() {
  const ref = useRef<HTMLDialogElement>(null);
  const link = (href: string, text: string) => (
    <a href={href} target="_blank" rel="noreferrer">
      {text}
    </a>
  );
  return (
    <>
      <button type="button" className="credits-btn" onClick={() => ref.current?.showModal()}>
        Data &amp; credits
      </button>
      <dialog ref={ref} className="search credits" aria-labelledby="credits-title" onClick={(e) => e.target === ref.current && ref.current.close()}>
        <div>
          <h2 id="credits-title">Where everything comes from</h2>
          <p>Made with {link('https://www.naturalearthdata.com/', 'Natural Earth')}. India is drawn with its official boundary.</p>
          <p>
            India’s states: {link('https://github.com/datameet/maps', 'India boundaries by DataMeet India community')},{' '}
            {link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}, simplified and matched to the world border.
          </p>
          <p>Country facts: {link('https://github.com/mledoze/countries', 'mledoze/countries')}, ODbL 1.0.</p>
          <p>Earth imagery: NASA, by way of {link('https://github.com/vasturiano/three-globe', 'three-globe')}.</p>
          <p>
            Live, straight from your browser: Wikipedia and Wikimedia Commons, Wikidata, World Bank, Open-Meteo,
            currency-api, Nager.Date, USGS, Radio Browser, NASA EONET, wheretheiss.at, Open Library and flagcdn.
          </p>
          <p>Borders and figures come from these sources and can be wrong or out of date.</p>
          <form method="dialog">
            <button className="pill dark">Close</button>
          </form>
        </div>
      </dialog>
    </>
  );
}
