import type { FetchOpts, SeriesPoint, Sourced } from '../lib/types';
import { cached, DAY } from './cache';
import { getJson, LiveError } from './http';
import { num } from './text';

const API = 'https://api.worldbank.org/v2';
/** A full every-country history is several hundred KB: too big to be worth localStorage. */
const MAX_PERSISTED_HISTORY_CHARS = 200_000;

const isIndicator = (code: string) => /^[A-Za-z0-9._]+$/.test(code);
const source = (indicator: string, iso2 = '') => ({
  name: 'World Bank',
  url: `https://data.worldbank.org/indicator/${encodeURIComponent(indicator)}${iso2 ? `?locations=${iso2}` : ''}`,
});

export interface Row {
  countryiso3code?: string;
  country?: { id?: string };
  date?: string;
  value?: number | null;
}
type Page<T> = [{ pages?: number; message?: unknown }, T[] | null];

/** Groups rows by ISO3, nulls removed, oldest first. `keep` filters out aggregate regions. */
export function parseRows(rows: Row[], keep?: Set<string>): Record<string, SeriesPoint[]> {
  const out: Record<string, SeriesPoint[]> = {};
  for (const row of rows) {
    const iso3 = row.countryiso3code;
    const year = num(row.date);
    const value = num(row.value);
    if (!iso3 || year === null || value === null || (keep && !keep.has(iso3))) continue;
    (out[iso3] ??= []).push({ year, value });
  }
  for (const series of Object.values(out)) series.sort((a, b) => a.year - b.year);
  return out;
}

export function latestOf(grouped: Record<string, SeriesPoint[]>): Record<string, SeriesPoint> {
  return Object.fromEntries(Object.entries(grouped).map(([iso3, series]) => [iso3, series[series.length - 1]]));
}

/** Real countries only: aggregates are listed with region id "NA". */
export function realCountries(list: { id?: string; region?: { id?: string } }[]): string[] {
  return list.filter((c) => c.id && c.region?.id && c.region.id !== 'NA').map((c) => c.id!);
}

/** null when the API rejects the country or indicator (it answers 200 with a message). */
async function fetchAll<T>(path: string, query: string, signal: AbortSignal, timeout?: number): Promise<T[] | null> {
  const rows: T[] = [];
  for (let page = 1, pages = 1; page <= pages; page++) {
    const url = `${API}/${path}?format=json&per_page=20000&page=${page}${query}`;
    const res = await getJson<Page<T>>(url, { signal, timeout });
    if (!Array.isArray(res)) throw new LiveError('parse', 'api.worldbank.org');
    if (res[0]?.message) return null;
    pages = res[0]?.pages ?? 1;
    rows.push(...(res[1] ?? []));
  }
  return rows;
}

async function countryCodes(signal: AbortSignal): Promise<Set<string>> {
  const list = await cached('wb:countries', { ttl: 30 * DAY, persist: true, signal }, async (s) => {
    const codes = realCountries((await fetchAll<{ id: string; region: { id: string } }>('country', '', s)) ?? []);
    if (!codes.length) throw new LiveError('parse', 'api.worldbank.org');
    return codes;
  });
  return new Set(list);
}

/** One indicator for every real country, grouped by ISO3. */
async function everyCountry(indicator: string, query: string, signal: AbortSignal) {
  const [countries, rows] = await Promise.all([
    countryCodes(signal),
    fetchAll<Row>(`country/all/indicator/${indicator}`, query, signal, 30_000),
  ]);
  const grouped = parseRows(rows ?? [], countries);
  return Object.keys(grouped).length ? grouped : null;
}

export async function indicatorSeries(iso3: string, indicator: string, opts: FetchOpts = {}): Promise<Sourced<SeriesPoint[]>> {
  if (!/^[A-Za-z]{3}$/.test(iso3) || !isIndicator(indicator)) return { data: null, source: source(indicator) };
  const code = iso3.toUpperCase();
  const hit = await cached(`wb:${code}:${indicator}`, { ttl: 7 * DAY, persist: true, signal: opts.signal }, async (s) => {
    const rows = (await fetchAll<Row>(`country/${code}/indicator/${indicator}`, '', s)) ?? [];
    return { iso2: rows[0]?.country?.id ?? '', series: parseRows(rows)[code] ?? [] };
  });
  return { data: hit.series.length ? hit.series : null, source: source(indicator, /^[A-Z]{2}$/.test(hit.iso2) ? hit.iso2 : '') };
}

export async function indicatorAll(indicator: string, opts: FetchOpts = {}): Promise<Sourced<Record<string, SeriesPoint[]>>> {
  if (!isIndicator(indicator)) return { data: null, source: source(indicator) };
  const data = await cached(
    `wb:*:${indicator}`,
    { ttl: 7 * DAY, persist: true, maxChars: MAX_PERSISTED_HISTORY_CHARS, signal: opts.signal },
    (s) => everyCountry(indicator, '&date=1960:2026', s),
  );
  return { data, source: source(indicator) };
}

export async function indicatorLatest(indicator: string, opts: FetchOpts = {}): Promise<Sourced<Record<string, SeriesPoint>>> {
  if (!isIndicator(indicator)) return { data: null, source: source(indicator) };
  const data = await cached(`wb:latest:${indicator}`, { ttl: 7 * DAY, persist: true, signal: opts.signal }, async (s) => {
    const grouped = await everyCountry(indicator, '&mrnev=1', s);
    return grouped && latestOf(grouped);
  });
  return { data, source: source(indicator) };
}
