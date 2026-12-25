/**
 * Shared contract between the build-time data pipeline (scripts/build-data.mjs),
 * the live data layer (src/live) and the UI. Change it here first.
 */

/* ------------------------------------------------------------------ static data */

/** public/data/countries.json : Country[] */
export interface Country {
  /** Stable feature id, same as `properties.id` in world.topo.json (ISO 3166-1 alpha-3 where one exists). */
  id: string;
  /** ISO 3166-1 alpha-2, '' when the territory has none. */
  iso2: string;
  /** ISO 3166-1 alpha-3, '' when the territory has none. */
  iso3: string;
  name: string;
  official: string;
  /** Native-language names, most important first. */
  native: { lang: string; name: string; official: string }[];
  capital: string[];
  /** [lat, lon] of the first capital, when known. */
  capitalLatLng: [number, number] | null;
  region: string;
  subregion: string;
  continent: string;
  languages: string[];
  currencies: { code: string; name: string; symbol: string }[];
  callingCodes: string[];
  tld: string[];
  /** Neighbouring country ids. */
  borders: string[];
  area: number | null;
  population: number | null;
  latlng: [number, number];
  /** [west, south, east, north] of the main landmass, used to frame the camera. */
  bbox: [number, number, number, number];
  independent: boolean;
  unMember: boolean;
  landlocked: boolean;
  flag: string;
  demonym: string;
  /** IANA zone names, the capital's zone first. */
  timezones: string[];
  /** Wikidata QID, e.g. "Q668". */
  qid: string;
  /** English Wikipedia article title. */
  wiki: string;
  /** True when public/data/admin1/{id}.topo.json exists. */
  hasAdmin1: boolean;
}

/** properties of each geometry in public/data/world.topo.json (object name "countries") */
export interface CountryProps {
  id: string;
  name: string;
  /** Label anchor. */
  lon: number;
  lat: number;
}

/** properties of each geometry in public/data/admin1/{id}.topo.json (object name "regions") */
export interface RegionProps {
  /** ISO 3166-2 where available (e.g. "IN-MH"), else a stable slug. Unique within the file. */
  id: string;
  name: string;
  /** Name in the local script, '' if unknown. */
  local: string;
  /** "State", "Union Territory", "Province" ... */
  type: string;
  capital: string;
  qid: string;
  wiki: string;
  lon: number;
  lat: number;
}

/** public/data/places.json : Place[] (cities for search and labels) */
export interface Place {
  n: string;
  /** Country id. */
  c: string;
  /** Region name if known. */
  r: string;
  lat: number;
  lon: number;
  pop: number;
  /** 1 = national capital. */
  cap: 0 | 1;
  tz: string;
}

/** public/data/regions-index.json : RegionIndexEntry[] (search across all states) */
export interface RegionIndexEntry {
  /** Country id. */
  c: string;
  id: string;
  n: string;
  lat: number;
  lon: number;
}

/* ------------------------------------------------------------------ live data */

export interface Source {
  name: string;
  url: string;
}

/** Every live call resolves to this. `data === null` means the source answered and has nothing. */
export interface Sourced<T> {
  data: T | null;
  source: Source;
}

export interface FetchOpts {
  signal?: AbortSignal;
}

export interface WikiSummary {
  title: string;
  description: string;
  extract: string;
  image: string | null;
  url: string;
}

export interface WikiSection {
  title: string;
  /** Plain text paragraphs, no HTML. */
  paragraphs: string[];
}

export interface WikiImage {
  /** ~640px wide thumbnail. */
  thumb: string;
  /** Larger version. */
  full: string;
  caption: string;
  page: string;
}

export interface Person {
  name: string;
  role: string;
  image: string | null;
  url: string;
}

export interface CountryFacts {
  leaders: Person[];
  government: string[];
  motto: string | null;
  anthem: { name: string; audio: string | null } | null;
  coatOfArms: string | null;
  inception: string | null;
  highestPoint: { name: string; elevation: number | null } | null;
  lowestPoint: { name: string; elevation: number | null } | null;
  drivingSide: string | null;
  largestCities: { name: string; population: number | null }[];
  hdi: { value: number; year: number | null } | null;
}

export interface RegionFacts {
  leaders: Person[];
  population: { value: number; year: number | null } | null;
  area: number | null;
  capital: string | null;
  inception: string | null;
  languages: string[];
  coatOfArms: string | null;
}

export interface Heritage {
  name: string;
  image: string | null;
  lat: number | null;
  lon: number | null;
  url: string;
}

export interface SeriesPoint {
  year: number;
  value: number;
}

export interface Weather {
  temperature: number;
  apparent: number;
  humidity: number;
  wind: number;
  code: number;
  isDay: boolean;
  timezone: string;
  sunrise: string;
  sunset: string;
  /** `rain` is the chance of precipitation in percent. */
  daily: { date: string; code: number; max: number; min: number; rain: number }[];
}

export interface AirQuality {
  usAqi: number;
  pm25: number;
  pm10: number;
}

export interface ExchangeRates {
  base: string;
  date: string;
  /** 1 unit of `base` in these currencies (upper-case ISO 4217 codes). */
  rates: Record<string, number>;
}

export interface Holiday {
  date: string;
  name: string;
  localName: string;
}

export interface Quake {
  id: string;
  mag: number;
  place: string;
  time: number;
  lat: number;
  lon: number;
  depth: number;
  url: string;
}

export interface RadioStation {
  id: string;
  name: string;
  url: string;
  homepage: string;
  favicon: string;
  tags: string[];
  language: string;
  codec: string;
  hls: boolean;
}

export interface NaturalEvent {
  id: string;
  title: string;
  category: string;
  lat: number;
  lon: number;
  date: string;
  url: string;
}

export interface OrbitPosition {
  lat: number;
  lon: number;
  altitudeKm: number;
  velocityKmh: number;
  time: number;
}

export interface Holding {
  title: string;
  year: number | null;
  author: string;
  cover: string | null;
  url: string;
}

export interface District {
  qid: string;
  name: string;
  /** Wikipedia article, or the Wikidata item when there is none. */
  url: string;
}

/** The single object the UI imports from src/live/index.ts as `live`. */
export interface LiveApi {
  /** Current districts of an Indian state, by its Wikidata item. */
  districts(stateQid: string, opts?: FetchOpts): Promise<Sourced<District[]>>;
  /** English article title for a Wikidata item. */
  wikiTitle(qid: string, opts?: FetchOpts): Promise<Sourced<string>>;
  wikiSummary(title: string, opts?: FetchOpts): Promise<Sourced<WikiSummary>>;
  /** Top-level article sections (History, Geography, Economy, Culture ...), references removed. */
  wikiSections(title: string, opts?: FetchOpts): Promise<Sourced<WikiSection[]>>;
  wikiImages(title: string, opts?: FetchOpts): Promise<Sourced<WikiImage[]>>;
  countryFacts(qid: string, opts?: FetchOpts): Promise<Sourced<CountryFacts>>;
  regionFacts(qid: string, opts?: FetchOpts): Promise<Sourced<RegionFacts>>;
  heritageSites(countryQid: string, opts?: FetchOpts): Promise<Sourced<Heritage[]>>;
  /** World Bank indicator for one country, oldest first, nulls removed. */
  indicatorSeries(iso3: string, indicator: string, opts?: FetchOpts): Promise<Sourced<SeriesPoint[]>>;
  /** World Bank indicator for every country: iso3 -> series (oldest first). Used by map lenses (large, on demand). */
  indicatorAll(indicator: string, opts?: FetchOpts): Promise<Sourced<Record<string, SeriesPoint[]>>>;
  /** Most recent non-empty value per country (World Bank mrnev=1; small). Used for ranks. */
  indicatorLatest(indicator: string, opts?: FetchOpts): Promise<Sourced<Record<string, SeriesPoint>>>;
  weather(lat: number, lon: number, opts?: FetchOpts): Promise<Sourced<Weather>>;
  airQuality(lat: number, lon: number, opts?: FetchOpts): Promise<Sourced<AirQuality>>;
  exchangeRates(base: string, opts?: FetchOpts): Promise<Sourced<ExchangeRates>>;
  /** Upcoming public holidays. data === [] or null when the country is not covered. */
  holidays(iso2: string, opts?: FetchOpts): Promise<Sourced<Holiday[]>>;
  /** Past 30 days, M >= 4, inside [west, south, east, north]; whole world when bbox omitted (past 24h, M >= 4). */
  quakes(bbox?: [number, number, number, number], opts?: FetchOpts): Promise<Sourced<Quake[]>>;
  radioStations(iso2: string, opts?: FetchOpts): Promise<Sourced<RadioStation[]>>;
  naturalEvents(opts?: FetchOpts): Promise<Sourced<NaturalEvent[]>>;
  issPosition(opts?: FetchOpts): Promise<Sourced<OrbitPosition>>;
  books(countryName: string, opts?: FetchOpts): Promise<Sourced<Holding[]>>;
}
