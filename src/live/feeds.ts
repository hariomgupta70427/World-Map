/** Weather, air, money, holidays, earthquakes, radio, natural events, ISS and books. */
import type {
  AirQuality,
  ExchangeRates,
  FetchOpts,
  Holding,
  Holiday,
  NaturalEvent,
  OrbitPosition,
  Quake,
  RadioStation,
  Sourced,
  Weather,
} from '../lib/types';
import { cached, DAY, HOUR, MINUTE } from './cache';
import { getJson, isAbort, LiveError } from './http';
import { cleanText, num, safeUrl, unique } from './text';

const validPoint = (lat: number, lon: number) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90;
/** In-range values pass through untouched, avoiding floating-point drift. */
export const wrapLon = (lon: number) => (Math.abs(lon) <= 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180);

/* ---------------------------------------------------------------- weather */

interface RawWeather {
  timezone?: string;
  current?: Record<string, number | null>;
  daily?: Record<string, (string | number | null)[]>;
}

export function parseWeather(raw: RawWeather | null): Weather | null {
  const c = raw?.current;
  const d = raw?.daily;
  const temperature = num(c?.temperature_2m);
  if (!c || !d || temperature === null) return null;
  const daily = (d.time ?? []).flatMap((date, i) => {
    const max = num(d.temperature_2m_max?.[i]);
    const min = num(d.temperature_2m_min?.[i]);
    if (max === null || min === null) return [];
    return [{ date: String(date), code: num(d.weather_code?.[i]) ?? 0, max, min, rain: num(d.precipitation_probability_max?.[i]) ?? 0 }];
  });
  return {
    temperature,
    apparent: num(c.apparent_temperature) ?? temperature,
    humidity: num(c.relative_humidity_2m) ?? 0,
    wind: num(c.wind_speed_10m) ?? 0,
    code: num(c.weather_code) ?? 0,
    isDay: c.is_day === 1,
    timezone: cleanText(raw!.timezone, 60),
    sunrise: cleanText(d.sunrise?.[0], 30),
    sunset: cleanText(d.sunset?.[0], 30),
    daily,
  };
}

export async function weather(lat: number, lon: number, opts: FetchOpts = {}): Promise<Sourced<Weather>> {
  const source = { name: 'Open-Meteo', url: 'https://open-meteo.com/' };
  if (!validPoint(lat, lon)) return { data: null, source };
  const at = `latitude=${lat.toFixed(2)}&longitude=${wrapLon(lon).toFixed(2)}`;
  const data = await cached(`wx:${at}`, { ttl: 10 * MINUTE, signal: opts.signal }, async (signal) =>
    parseWeather(
      await getJson<RawWeather>(
        `https://api.open-meteo.com/v1/forecast?${at}` +
          '&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code,is_day' +
          '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
          '&timezone=auto&forecast_days=7',
        { signal },
      ),
    ),
  );
  return { data, source };
}

export async function airQuality(lat: number, lon: number, opts: FetchOpts = {}): Promise<Sourced<AirQuality>> {
  const source = { name: 'Open-Meteo Air Quality (CAMS)', url: 'https://open-meteo.com/en/docs/air-quality-api' };
  if (!validPoint(lat, lon)) return { data: null, source };
  const at = `latitude=${lat.toFixed(2)}&longitude=${wrapLon(lon).toFixed(2)}`;
  const data = await cached(`air:${at}`, { ttl: 15 * MINUTE, signal: opts.signal }, async (signal) => {
    const raw = await getJson<{ current?: Record<string, number | null> }>(
      `https://air-quality-api.open-meteo.com/v1/air-quality?${at}&current=us_aqi,pm2_5,pm10`,
      { signal },
    );
    const usAqi = num(raw?.current?.us_aqi);
    const pm25 = num(raw?.current?.pm2_5);
    const pm10 = num(raw?.current?.pm10);
    return usAqi === null || pm25 === null || pm10 === null ? null : { usAqi, pm25, pm10 };
  });
  return { data, source };
}

/* ---------------------------------------------------------------- exchange rates */

function isoCurrencies(): Set<string> | null {
  try {
    return new Set(Intl.supportedValuesOf('currency'));
  } catch {
    return null;
  }
}

/** Upper-cases codes and drops crypto tokens and metals that the source mixes in. */
export function parseRates(rates: Record<string, unknown> | undefined, known = isoCurrencies()): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(rates ?? {})) {
    const code = key.toUpperCase();
    const n = num(value);
    if (!/^[A-Z]{3}$/.test(code) || n === null || n <= 0 || (known && !known.has(code))) continue;
    out[code] = n;
  }
  return out;
}

export async function exchangeRates(base: string, opts: FetchOpts = {}): Promise<Sourced<ExchangeRates>> {
  const code = base.trim().toUpperCase();
  const primary = { name: 'Currency API (fawazahmed0)', url: 'https://github.com/fawazahmed0/exchange-api' };
  const backup = { name: 'Frankfurter (ECB)', url: 'https://frankfurter.dev/' };
  if (!/^[A-Z]{3}$/.test(code)) return { data: null, source: primary };

  return cached(`fx:${code}`, { ttl: 6 * HOUR, signal: opts.signal }, async (signal): Promise<Sourced<ExchangeRates>> => {
    const lower = code.toLowerCase();
    let failure: unknown;
    try {
      const raw = await getJson<Record<string, unknown>>(
        `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${lower}.json`,
        { signal, emptyOn: [404] },
      );
      const rates = parseRates(raw?.[lower] as Record<string, unknown> | undefined);
      if (Object.keys(rates).length > 1) return { data: { base: code, date: cleanText(raw!.date, 20), rates }, source: primary };
    } catch (e) {
      if (isAbort(e)) throw e;
      failure = e;
    }
    // api.frankfurter.app now 301-redirects here.
    const raw = await getJson<{ date?: string; rates?: Record<string, number> }>(
      `https://api.frankfurter.dev/v1/latest?base=${code}`,
      { signal, emptyOn: [404, 422] },
    );
    const rates = parseRates(raw?.rates);
    if (Object.keys(rates).length) {
      return { data: { base: code, date: cleanText(raw!.date, 20), rates: { [code]: 1, ...rates } }, source: backup };
    }
    // The main source failed and the backup lacks this currency: report the failure, not "no data".
    if (failure) throw failure;
    return { data: null, source: primary };
  });
}

/* ---------------------------------------------------------------- holidays */

export function parseHolidays(raw: unknown): Holiday[] {
  if (!Array.isArray(raw)) return [];
  const list = raw.map((h) => ({
    date: cleanText(h?.date, 10),
    name: cleanText(h?.name, 200),
    localName: cleanText(h?.localName, 200),
  }));
  return unique(
    list.filter((h) => h.date && h.name),
    (h) => `${h.date}|${h.name}`,
  );
}

export async function holidays(iso2: string, opts: FetchOpts = {}): Promise<Sourced<Holiday[]>> {
  const code = iso2.trim().toUpperCase();
  const source = { name: 'Nager.Date', url: 'https://date.nager.at/' };
  if (!/^[A-Z]{2}$/.test(code)) return { data: null, source };
  const data = await cached(`hol:${code}`, { ttl: 12 * HOUR, signal: opts.signal }, async (signal) => {
    // 204 = country not covered (India), 404 = unknown code.
    const list = parseHolidays(await getJson(`https://date.nager.at/api/v3/NextPublicHolidays/${code}`, { signal, emptyOn: [404] }));
    return list.length ? list : null;
  });
  return { data, source };
}

/* ---------------------------------------------------------------- earthquakes */

/** Query string for a [west, south, east, north] box; USGS accepts longitudes up to 360 for the antimeridian. */
export function bboxParams(bbox: [number, number, number, number]): string {
  const [west, south, east, north] = bbox;
  let w = west;
  let e = east < west ? east + 360 : east;
  const span = e - w;
  if (span < 360 && (w < -180 || w > 180)) {
    w = wrapLon(w);
    e = w + span;
  }
  const clamp = (v: number) => Math.max(-90, Math.min(90, v));
  const lat = `&minlatitude=${clamp(south)}&maxlatitude=${clamp(north)}`;
  return span >= 360 ? lat : `${lat}&minlongitude=${+w.toFixed(4)}&maxlongitude=${+e.toFixed(4)}`;
}

interface RawQuakes {
  features?: {
    id?: string;
    properties?: { mag?: number; place?: string; time?: number; url?: string };
    geometry?: { coordinates?: number[] };
  }[];
}

export function parseQuakes(raw: RawQuakes | null): Quake[] {
  return (raw?.features ?? []).flatMap((f) => {
    const [lon, lat, depth] = f.geometry?.coordinates ?? [];
    const mag = num(f.properties?.mag);
    const time = num(f.properties?.time);
    const url = safeUrl(f.properties?.url);
    if (!f.id || mag === null || time === null || !url || num(lat) === null || num(lon) === null) return [];
    return [{ id: f.id, mag, place: cleanText(f.properties!.place, 200), time, lat, lon: wrapLon(lon), depth: num(depth) ?? 0, url }];
  });
}

export async function quakes(bbox?: [number, number, number, number], opts: FetchOpts = {}): Promise<Sourced<Quake[]>> {
  const source = { name: 'USGS', url: 'https://earthquake.usgs.gov/earthquakes/map/' };
  if (bbox && !bbox.every(Number.isFinite)) return { data: null, source };
  const box = bbox ? bboxParams(bbox) : '';
  const data = await cached(`eq:${box || 'world'}`, { ttl: 5 * MINUTE, signal: opts.signal }, async (signal) => {
    // Rounded to the hour so the URL stays cacheable.
    const hour = Math.floor(Date.now() / HOUR) * HOUR;
    const start = new Date(hour - (bbox ? 30 : 1) * DAY).toISOString().slice(0, 19);
    const url = `https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=4&orderby=time&limit=500&starttime=${start}${box}`;
    return parseQuakes(await getJson<RawQuakes>(url, { signal }));
  });
  return { data, source };
}

/* ---------------------------------------------------------------- radio */

const RADIO_MIRRORS = ['https://de1.api.radio-browser.info', 'https://all.api.radio-browser.info'];

export function parseStations(raw: unknown, limit = 60): RadioStation[] {
  if (!Array.isArray(raw)) return [];
  const stations = raw.flatMap((s): RadioStation[] => {
    // Stream links are never upgraded: only what the directory already lists as https plays on an https page.
    const stream = String(s?.url_resolved || s?.url || '');
    const url = stream.startsWith('https://') ? safeUrl(stream) : null;
    const name = cleanText(s?.name, 120);
    if (!url || !name || !s.stationuuid) return [];
    return [
      {
        id: cleanText(s.stationuuid, 60),
        name,
        url,
        homepage: safeUrl(s.homepage) ?? '',
        favicon: safeUrl(s.favicon) ?? '',
        tags: cleanText(s.tags, 300)
          .split(',')
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 6),
        language: cleanText(s.language, 80),
        codec: cleanText(s.codec, 20),
        hls: s.hls === 1,
      },
    ];
  });
  const byUrl = unique(stations, (s) => s.url);
  return unique(byUrl, (s) => s.name.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '') || s.id).slice(0, limit);
}

export async function radioStations(iso2: string, opts: FetchOpts = {}): Promise<Sourced<RadioStation[]>> {
  const code = iso2.trim().toUpperCase();
  const source = { name: 'Radio Browser', url: 'https://www.radio-browser.info/' };
  if (!/^[A-Z]{2}$/.test(code)) return { data: null, source };
  const data = await cached(`radio:${code}`, { ttl: HOUR, signal: opts.signal }, async (signal) => {
    const path = `/json/stations/bycountrycodeexact/${code}?order=clickcount&reverse=true&hidebroken=true&is_https=true&limit=150`;
    let failure: unknown;
    for (const mirror of RADIO_MIRRORS) {
      try {
        const list = parseStations(await getJson(mirror + path, { signal, timeout: 8000 }));
        return list.length ? list : null;
      } catch (e) {
        if (isAbort(e)) throw e;
        failure = e;
      }
    }
    throw failure;
  });
  return { data, source };
}

/* ---------------------------------------------------------------- natural events */

interface RawEvents {
  events?: {
    id?: string;
    title?: string;
    link?: string;
    categories?: { title?: string }[];
    sources?: { url?: string }[];
    geometry?: { date?: string; type?: string; coordinates?: unknown }[];
  }[];
}

export function parseEvents(raw: RawEvents | null): NaturalEvent[] {
  return (raw?.events ?? []).flatMap((e) => {
    // Geometries are a track; the newest one is where the event is now.
    const last = [...(e.geometry ?? [])].sort((a, b) => Date.parse(a.date ?? '') - Date.parse(b.date ?? '')).at(-1);
    let point = last?.coordinates;
    if (last?.type === 'Polygon') {
      const ring = (point as number[][][] | undefined)?.[0] ?? [];
      const mean = (i: number) => ring.reduce((sum, p) => sum + p[i], 0) / ring.length;
      point = ring.length ? [mean(0), mean(1)] : undefined;
    }
    const [lon, lat] = (Array.isArray(point) ? point : []) as number[];
    // Some upstream links are data files; the EONET record is the better thing to open then.
    const external = safeUrl(e.sources?.[0]?.url);
    const url = external && !/\.(tcw|txt|kmz|kml|zip|xml|json)$/i.test(external) ? external : safeUrl(e.link);
    if (!e.id || !url || num(lat) === null || num(lon) === null) return [];
    return [
      {
        id: e.id,
        title: cleanText(e.title, 200),
        category: cleanText(e.categories?.[0]?.title, 60),
        lat,
        lon: wrapLon(lon),
        date: cleanText(last!.date, 30),
        url,
      },
    ];
  });
}

export async function naturalEvents(opts: FetchOpts = {}): Promise<Sourced<NaturalEvent[]>> {
  const source = { name: 'NASA EONET', url: 'https://eonet.gsfc.nasa.gov/' };
  const data = await cached('eonet', { ttl: 15 * MINUTE, signal: opts.signal }, async (signal) => {
    // Unfiltered "open" is over 7,000 events (5 MB), almost all wildfires, so those are capped separately.
    const api = 'https://eonet.gsfc.nasa.gov/api/v3/events?status=open';
    const others = 'severeStorms,volcanoes,seaLakeIce,floods,earthquakes,drought,dustHaze,landslides,manmade,snow,tempExtremes,waterColor';
    const results = await Promise.allSettled([
      getJson<RawEvents>(`${api}&category=${others}`, { signal }),
      getJson<RawEvents>(`${api}&category=wildfires&limit=200`, { signal }),
    ]);
    const list = results.flatMap((r) => (r.status === 'fulfilled' ? parseEvents(r.value) : []));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed && !list.length) throw failed.reason;
    return unique(list, (e) => e.id);
  });
  return { data, source };
}

/* ---------------------------------------------------------------- ISS */

export async function issPosition(opts: FetchOpts = {}): Promise<Sourced<OrbitPosition>> {
  const source = { name: 'Where the ISS at?', url: 'https://wheretheiss.at/' };
  const data = await cached('iss', { ttl: 2000, signal: opts.signal }, async (signal) => {
    const raw = await getJson<Record<string, number>>('https://api.wheretheiss.at/v1/satellites/25544', { signal });
    const lat = num(raw?.latitude);
    const lon = num(raw?.longitude);
    if (lat === null || lon === null) throw new LiveError('parse', 'api.wheretheiss.at');
    return {
      lat,
      lon,
      altitudeKm: num(raw!.altitude) ?? 0,
      velocityKmh: num(raw!.velocity) ?? 0,
      time: (num(raw!.timestamp) ?? 0) * 1000,
    };
  });
  return { data, source };
}

/* ---------------------------------------------------------------- books */

interface RawBooks {
  docs?: { key?: string; title?: string; author_name?: string[]; first_publish_year?: number; cover_i?: number }[];
}

export function parseBooks(raw: RawBooks | null): Holding[] {
  return (raw?.docs ?? []).flatMap((d) => {
    const title = cleanText(d.title, 200);
    if (!title || !/^\/works\/OL\w+$/.test(d.key ?? '')) return [];
    const cover = num(d.cover_i);
    return [
      {
        title,
        year: num(d.first_publish_year),
        author: cleanText((d.author_name ?? []).slice(0, 2).join(', '), 120),
        cover: cover && cover > 0 ? `https://covers.openlibrary.org/b/id/${cover}-M.jpg` : null,
        url: `https://openlibrary.org${d.key}`,
      },
    ];
  });
}

export async function books(countryName: string, opts: FetchOpts = {}): Promise<Sourced<Holding[]>> {
  const name = countryName.trim();
  const slug = encodeURIComponent(name.toLowerCase().replace(/\s+/g, '_'));
  const source = { name: 'Open Library', url: `https://openlibrary.org/subjects/${slug}` };
  if (!name) return { data: null, source };
  const data = await cached(`books:${name.toLowerCase()}`, { ttl: DAY, signal: opts.signal }, async (signal) => {
    const url = `https://openlibrary.org/search.json?subject=${encodeURIComponent(name)}&limit=24&fields=key,title,author_name,first_publish_year,cover_i`;
    const list = parseBooks(await getJson<RawBooks>(url, { signal }));
    return list.length ? list : null;
  });
  return { data, source };
}
