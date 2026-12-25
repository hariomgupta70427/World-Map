import type { CountryFacts, FetchOpts, Heritage, Person, RegionFacts, Sourced } from '../lib/types';
import { cached, DAY } from './cache';
import { createQueue, getJson, isAbort } from './http';
import { cleanText, mediaUrl, num, safeUrl, unique } from './text';

const SPARQL = 'https://query.wikidata.org/sparql?format=json&query=';
const COMMONS = 'https://commons.wikimedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*';
const FILE_PATH = 'Special:FilePath/';

const queue = createQueue(2);
const isQid = (qid: string) => /^Q[1-9]\d*$/.test(qid);
const source = (qid: string) => ({
  name: 'Wikidata',
  url: isQid(qid) ? `https://www.wikidata.org/wiki/${qid}` : 'https://www.wikidata.org/',
});

export type Binding = Record<string, { value: string } | undefined>;
interface SparqlResult {
  results?: { bindings?: Binding[] };
}

async function sparql(query: string, signal: AbortSignal): Promise<Binding[]> {
  const res = await queue(() => getJson<SparqlResult>(SPARQL + encodeURIComponent(query), { signal }), signal);
  return res?.results?.bindings ?? [];
}

/* ---------------------------------------------------------------- statements */

interface Statement {
  prop: string;
  value: string;
  label: string;
  rank: 'preferred' | 'normal';
  start: string;
  end: string;
  time: string;
  row: Binding;
}

export function toStatements(rows: Binding[]): Statement[] {
  const statements = rows
    .filter((r) => r.prop && r.v && !r.rank?.value.endsWith('DeprecatedRank'))
    .map((r) => ({
      prop: r.prop!.value,
      value: r.v!.value,
      label: r.vLabel?.value ?? '',
      rank: r.rank?.value.endsWith('PreferredRank') ? ('preferred' as const) : ('normal' as const),
      start: r.start?.value ?? '',
      end: r.end?.value ?? '',
      time: r.time?.value ?? '',
      row: r,
    }));
  // OPTIONAL joins (several pictures, several elevations) repeat a statement: keep the first row.
  return unique(statements, (s) => s.row.st?.value ?? `${s.prop}|${s.value}|${s.start}|${s.time}`);
}

/** Statements still in force: started, not ended, preferred rank winning over normal. */
export function current(statements: Statement[], prop: string, now = Date.now()): Statement[] {
  const live = statements.filter((s) => {
    if (s.prop !== prop) return false;
    if (s.end && !(Date.parse(s.end) > now)) return false;
    return !(s.start && Date.parse(s.start) > now);
  });
  const preferred = live.filter((s) => s.rank === 'preferred');
  return preferred.length ? preferred : live;
}

/** For offices with a single holder: without a preferred rank, the latest start date wins. */
export function currentHolders(statements: Statement[], prop: string, now = Date.now()): Statement[] {
  const pool = current(statements, prop, now);
  if (pool.some((s) => s.rank === 'preferred') || !pool.some((s) => s.start)) return pool.slice(0, 4);
  const newest = pool.map((s) => s.start).sort().at(-1);
  return pool.filter((s) => s.start === newest);
}

/** The most recently dated value; undated ones only count when nothing is dated. */
function latestDated(statements: Statement[], prop: string): Statement | null {
  const all = statements.filter((s) => s.prop === prop);
  const dated = all.filter((s) => s.time).sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  return dated[0] ?? all.find((s) => s.rank === 'preferred') ?? all[0] ?? null;
}

function titleFromArticle(url: string | undefined): string {
  const slug = url?.split('/wiki/')[1];
  if (!slug) return '';
  try {
    return decodeURIComponent(slug).replace(/_/g, ' ').replace(/ \([^)]*\)$/, '');
  } catch {
    return '';
  }
}

/** English label, falling back to the English article title when the label is missing or not in Latin script. */
export function entityName(label: string | undefined, article: string | undefined): string {
  const text = cleanText(label, 200);
  if (text && !/^Q\d+$/.test(text) && /\p{Script=Latin}/u.test(text)) return text;
  return cleanText(titleFromArticle(article), 200) || (/^Q\d+$/.test(text) ? '' : text);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Wikidata time -> readable text honouring its precision (9 = year, 10 = month, 11 = day). */
export function formatDate(value: string, precision: number | null): string | null {
  const m = /^\+?(-?)(\d+)-(\d\d)-(\d\d)/.exec(value);
  if (!m) return null;
  const [, sign, y, mo, d] = m;
  // RDF years are astronomical: year 0 is 1 BCE.
  const year = sign ? `${Number(y) + 1} BCE` : Number(y) === 0 ? '1 BCE' : String(Number(y));
  const month = MONTHS[Number(mo) - 1];
  const p = precision ?? 11;
  if (p >= 11 && month && Number(d)) return `${Number(d)} ${month} ${year}`;
  if (p === 10 && month) return `${month} ${year}`;
  if (p >= 9) return year;
  if (p === 8) return sign ? year : `${Math.floor(Number(y) / 10) * 10}s`;
  return `c. ${year}`;
}

function inception(st: Statement[]): string | null {
  const best = current(st, 'P571')[0] ?? st.find((s) => s.prop === 'P571');
  return best ? formatDate(best.value, num(best.row.prec?.value)) : null;
}

/* ---------------------------------------------------------------- stale office holders */

/*
 * A country's or state's "head of government" statement is sometimes left behind after a change,
 * while the people's own "position held" statements are up to date. Those are used to correct it.
 */

const OFFICES = [
  { holder: 'P35', office: 'P1906' },
  { holder: 'P6', office: 'P1313' },
] as const;

const qidOf = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);

/** Offices with exactly one listed holder and a known start date: the only cases that can be checked. */
function checkableOffices(st: Statement[]): { holderProp: string; office: string; held: Statement }[] {
  return OFFICES.flatMap(({ holder, office }) => {
    const title = current(st, office);
    const held = currentHolders(st, holder);
    if (title.length !== 1 || held.length !== 1 || !held[0].start) return [];
    const qid = qidOf(title[0].value);
    return isQid(qid) && isQid(qidOf(held[0].value)) ? [{ holderProp: holder, office: qid, held: held[0] }] : [];
  });
}

/**
 * Replaces a holder only when both hold: their own record says they left the office after the listed
 * start, and someone else holds it since then with no end date.
 */
export function replaceStale(st: Statement[], rows: Binding[], now = Date.now()): Statement[] {
  let result = st;
  for (const { holderProp, office, held } of checkableOffices(st)) {
    const since = Date.parse(held.start);
    const mine = rows.filter((r) => r.office && qidOf(r.office.value) === office);
    const own = mine.filter((r) => r.p?.value === held.value);
    const left = own.some((r) => r.end && Date.parse(r.end.value) >= since && Date.parse(r.end.value) <= now);
    const stillIn = own.some((r) => !r.end && r.start && Date.parse(r.start.value) <= now);
    if (!left || stillIn) continue;
    const next = mine
      .filter((r) => r.p && r.p.value !== held.value && !r.end && r.start)
      .filter((r) => Date.parse(r.start!.value) > since && Date.parse(r.start!.value) <= now)
      .sort((a, b) => Date.parse(b.start!.value) - Date.parse(a.start!.value))[0];
    if (!next) continue;
    const replacement: Statement = {
      prop: holderProp,
      value: next.p!.value,
      label: next.pLabel?.value ?? '',
      rank: 'preferred',
      start: next.start!.value,
      end: '',
      time: '',
      row: { v: next.p, vLabel: next.pLabel, img: next.img, article: next.article },
    };
    result = [...result.filter((s) => s.prop !== holderProp), replacement];
  }
  return result;
}

function officeQuery(pairs: { office: string; held: Statement }[]): string {
  const values = pairs.map((p) => `(wd:${p.office} wd:${qidOf(p.held.value)})`).join(' ');
  return `SELECT ?office ?p ?pLabel ?start ?end ?img ?article WHERE {
  VALUES (?office ?held) { ${values} }
  {
    ?held p:P39 ?st . ?st ps:P39 ?office .
    OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end }
    BIND(?held AS ?p)
  } UNION {
    ?p p:P39 ?st . ?st ps:P39 ?office ; pq:P580 ?start ; wikibase:rank ?rank .
    FILTER(?rank != wikibase:DeprecatedRank)
    FILTER NOT EXISTS { ?st pq:P582 ?any }
    OPTIONAL { ?p wdt:P18 ?img }
    ${ARTICLE('?p', '?article')}
  }
  ${LABELS}
}`;
}

async function withCurrentHolders(st: Statement[], signal: AbortSignal): Promise<Statement[]> {
  const pairs = checkableOffices(st);
  if (!pairs.length) return st;
  try {
    return replaceStale(st, await sparql(officeQuery(pairs), signal));
  } catch (e) {
    if (isAbort(e)) throw e;
    return st; // the cross-check is a bonus: keep the listed holders if it cannot run
  }
}

/* ---------------------------------------------------------------- Commons files */

export function commonsFileName(url: string | undefined): string | null {
  const part = url?.split(FILE_PATH)[1];
  if (!part) return null;
  try {
    return decodeURIComponent(part.split('?')[0]).replace(/_/g, ' ');
  } catch {
    return null;
  }
}

const filePathUrl = (name: string, width?: number) =>
  `https://commons.wikimedia.org/wiki/${FILE_PATH}${encodeURIComponent(name)}${width ? `?width=${width}` : ''}`;

interface RawVideoInfo {
  query?: {
    pages?: {
      title?: string;
      videoinfo?: { url?: string; thumburl?: string; mime?: string; derivatives?: { src?: string; type?: string }[] }[];
    }[];
  };
}

/** File name -> direct URL: a 500px thumbnail for pictures, an MP3 transcode for audio when there is one. */
export function parseCommonsFiles(raw: RawVideoInfo | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const page of raw?.query?.pages ?? []) {
    const info = page.videoinfo?.[0];
    if (!page.title || !info) continue;
    const direct = info.mime?.startsWith('image/')
      ? (mediaUrl(info.thumburl) ?? mediaUrl(info.url))
      : (mediaUrl(info.derivatives?.find((d) => d.type?.startsWith('audio/mpeg'))?.src) ?? mediaUrl(info.url));
    if (direct) out[page.title.replace(/^File:/, '')] = direct;
  }
  return out;
}

type FileResolver = (url: string | undefined) => string | null;

/** Resolves Special:FilePath links to direct, CORS-friendly URLs; falls back to the redirecting link. */
async function resolveFiles(urls: (string | undefined)[], signal: AbortSignal): Promise<FileResolver> {
  const names = [...new Set(urls.map(commonsFileName).filter((n): n is string => !!n))];
  let found: Record<string, string> = {};
  try {
    for (let i = 0; i < names.length; i += 50) {
      const titles = names
        .slice(i, i + 50)
        .map((n) => `File:${n}`)
        .join('|');
      const url = `${COMMONS}&prop=videoinfo&viprop=url%7Cmime%7Cderivatives&viurlwidth=500&titles=${encodeURIComponent(titles)}`;
      const batch = await cached(`file:${titles}`, { ttl: DAY, signal }, async (s) =>
        parseCommonsFiles(await getJson<RawVideoInfo>(url, { signal: s })),
      );
      found = { ...found, ...batch };
    }
  } catch (e) {
    if (isAbort(e)) throw e;
    // Commons being unreachable must not sink the facts themselves.
  }
  return (url) => {
    const name = commonsFileName(url);
    if (!name) return null;
    // ?width= on an audio file is ignored by Commons, so one fallback form serves both.
    return found[name] ?? filePathUrl(name, /\.(ogg|oga|opus|mp3|wav|flac|mid)$/i.test(name) ? undefined : 500);
  };
}

/* ---------------------------------------------------------------- queries */

const LABELS = 'SERVICE wikibase:label { bd:serviceParam wikibase:language "en,mul,hi". }';
const ARTICLE = (v: string, out: string) => `OPTIONAL { ${out} schema:about ${v} ; schema:isPartOf <https://en.wikipedia.org/> . }`;

function factsQuery(qid: string, props: string[]): string {
  const values = props.map((p) => `(p:${p} ps:${p} "${p}")`).join(' ');
  return `SELECT ?prop ?st ?v ?vLabel ?rank ?start ?end ?time ?prec ?qty ?elev ?audio ?img ?article ?role WHERE {
  VALUES (?p ?ps ?prop) { ${values} }
  wd:${qid} ?p ?st . ?st ?ps ?v ; wikibase:rank ?rank .
  OPTIONAL { ?st pq:P580 ?start } OPTIONAL { ?st pq:P582 ?end } OPTIONAL { ?st pq:P585 ?time }
  OPTIONAL { ?st pq:P3831/rdfs:label ?role FILTER(LANG(?role) = "en") }
  OPTIONAL { ?st psv:P571/wikibase:timePrecision ?prec }
  OPTIONAL { ?st psn:P2046/wikibase:quantityAmount ?qty }
  OPTIONAL { ?v p:P2044/psn:P2044/wikibase:quantityAmount ?elev }
  OPTIONAL { ?v wdt:P51 ?audio }
  OPTIONAL { ?v wdt:P18 ?img }
  ${ARTICLE('?v', '?article')}
  ${LABELS}
}`;
}

const COUNTRY_PROPS = ['P35', 'P6', 'P1906', 'P1313', 'P122', 'P1546', 'P1451', 'P85', 'P94', 'P571', 'P610', 'P1589', 'P1622', 'P1081'];
const REGION_PROPS = ['P35', 'P6', 'P1906', 'P1313', 'P1082', 'P2046', 'P36', 'P571', 'P37', 'P94', 'P158'];

/** Current office holders; one entry per person even if they hold both offices. */
function leadersFrom(
  st: Statement[],
  offices: { holder: 'P35' | 'P6'; office: 'P1906' | 'P1313'; fallback: string }[],
  file: FileResolver,
): Person[] {
  const people: (Person & { id: string })[] = [];
  for (const { holder, office, fallback } of offices) {
    const title = current(st, office)[0];
    const role = (title && entityName(title.label, title.row.article?.value)) || fallback;
    for (const s of currentHolders(st, holder)) {
      const name = entityName(s.label, s.row.article?.value);
      const url = safeUrl(s.row.article?.value) ?? safeUrl(s.value);
      if (!name || !url) continue;
      people.push({ id: s.value, name, role, image: file(s.row.img?.value), url });
    }
  }
  return unique(people, (p) => p.id).map(({ name, role, image, url }) => ({ name, role, image, url }));
}

const elevationOf = (s: Statement | undefined) => {
  if (!s) return null;
  const name = entityName(s.label, s.row.article?.value);
  const elevation = num(s.row.elev?.value);
  return name ? { name, elevation: elevation === null ? null : Math.round(elevation) } : null;
};

const labelsOf = (list: Statement[]) =>
  unique(list.map((s) => entityName(s.label, s.row.article?.value)).filter(Boolean), (n) => n.toLowerCase());

export function buildCountryFacts(st: Statement[], file: FileResolver): Omit<CountryFacts, 'largestCities'> {
  // A motto is either a motto item (P1546) or a preferred motto text; other P1451 values are often tourism slogans.
  const mottoItem = currentHolders(st, 'P1546')[0];
  const mottoText = current(st, 'P1451').find((s) => s.rank === 'preferred' && !/slogan/i.test(s.row.role?.value ?? ''));
  const motto = (mottoItem && entityName(mottoItem.label, mottoItem.row.article?.value)) || cleanText(mottoText?.value, 300) || null;

  const anthem = current(st, 'P85')[0];
  const anthemName = anthem && entityName(anthem.label, anthem.row.article?.value);
  const hdi = latestDated(st, 'P1081');
  const hdiValue = num(hdi?.value);
  const side = current(st, 'P1622')[0];

  return {
    leaders: leadersFrom(
      st,
      [
        { holder: 'P35', office: 'P1906', fallback: 'Head of state' },
        { holder: 'P6', office: 'P1313', fallback: 'Head of government' },
      ],
      file,
    ),
    government: labelsOf(current(st, 'P122')),
    motto,
    anthem: anthemName ? { name: anthemName, audio: file(anthem.row.audio?.value) } : null,
    coatOfArms: file(current(st, 'P94')[0]?.value),
    inception: inception(st),
    highestPoint: elevationOf(current(st, 'P610')[0]),
    lowestPoint: elevationOf(current(st, 'P1589')[0]),
    drivingSide: (side && cleanText(side.label, 40)) || null,
    hdi: hdi && hdiValue !== null ? { value: hdiValue, year: hdi.time ? Number(hdi.time.slice(0, 4)) : null } : null,
  };
}

export function buildRegionFacts(st: Statement[], file: FileResolver): RegionFacts {
  const population = latestDated(st, 'P1082');
  const people = num(population?.value);
  const area = num(current(st, 'P2046')[0]?.row.qty?.value); // normalised to square metres
  const capital = currentHolders(st, 'P36')[0];
  return {
    leaders: leadersFrom(
      st,
      [
        { holder: 'P6', office: 'P1313', fallback: 'Head of government' },
        { holder: 'P35', office: 'P1906', fallback: 'Head of state' },
      ],
      file,
    ),
    population:
      population && people !== null
        ? { value: Math.round(people), year: population.time ? Number(population.time.slice(0, 4)) : null }
        : null,
    area: area === null ? null : Math.round(area / 1e6),
    capital: (capital && entityName(capital.label, capital.row.article?.value)) || null,
    inception: inception(st),
    languages: labelsOf(current(st, 'P37')),
    coatOfArms: file(current(st, 'P94')[0]?.value ?? current(st, 'P158')[0]?.value),
  };
}

const fileValues = (st: Statement[]) =>
  st.flatMap((s) => {
    if (s.prop === 'P35' || s.prop === 'P6') return [s.end ? undefined : s.row.img?.value];
    if (s.prop === 'P85') return [s.row.audio?.value];
    return s.prop === 'P94' || s.prop === 'P158' ? [s.value] : [];
  });

/* ---------------------------------------------------------------- cities */

const CITY_TYPES = 'wd:Q515 wd:Q1549591 wd:Q200250 wd:Q1637706 wd:Q174844 wd:Q494721 wd:Q1093829 wd:Q5119 wd:Q51929311';

export function parseCities(rows: Binding[]): CountryFacts['largestCities'] {
  const cities = rows
    .map((r) => ({ name: entityName(r.cLabel?.value, r.article?.value), population: num(r.pop?.value) }))
    .filter((c) => c.name && !/metropol|urban area|agglomeration/i.test(c.name))
    .sort((a, b) => (b.population ?? 0) - (a.population ?? 0));
  return unique(cities, (c) => c.name).slice(0, 8);
}

/** Starting from the city classes (not from the country) is what keeps this under a few seconds. */
function citiesQuery(qid: string): string {
  return `SELECT ?c ?cLabel ?pop ?article WHERE {
  { SELECT ?c (MAX(?p) AS ?pop) WHERE {
      hint:Query hint:optimizer "None".
      VALUES ?t { ${CITY_TYPES} } ?c wdt:P31 ?t . ?c wdt:P17 wd:${qid} . ?c wdt:P1082 ?p .
    } GROUP BY ?c ORDER BY DESC(?pop) LIMIT 14 }
  ${ARTICLE('?c', '?article')}
  ${LABELS}
}`;
}

/* ---------------------------------------------------------------- public calls */

export async function countryFacts(qid: string, opts: FetchOpts = {}): Promise<Sourced<CountryFacts>> {
  if (!isQid(qid)) return { data: null, source: source(qid) };
  const { signal } = opts;
  // Cached separately, so a failed city query is retried next time instead of being remembered.
  const facts = cached(`country:${qid}`, { ttl: DAY, persist: true, signal }, async (s) => {
    const st = await withCurrentHolders(toStatements(await sparql(factsQuery(qid, COUNTRY_PROPS), s)), s);
    return st.length ? buildCountryFacts(st, await resolveFiles(fileValues(st), s)) : null;
  });
  const cities = cached(`cities:${qid}`, { ttl: 7 * DAY, persist: true, signal }, async (s) =>
    parseCities(await sparql(citiesQuery(qid), s)),
  ).catch((e) => {
    if (isAbort(e)) throw e;
    return [] as CountryFacts['largestCities'];
  });
  const [base, largestCities] = await Promise.all([facts, cities]);
  return { data: base ? { ...base, largestCities } : null, source: source(qid) };
}

export async function regionFacts(qid: string, opts: FetchOpts = {}): Promise<Sourced<RegionFacts>> {
  if (!isQid(qid)) return { data: null, source: source(qid) };
  const data = await cached(`region:${qid}`, { ttl: DAY, persist: true, signal: opts.signal }, async (s) => {
    const st = await withCurrentHolders(toStatements(await sparql(factsQuery(qid, REGION_PROPS), s)), s);
    return st.length ? buildRegionFacts(st, await resolveFiles(fileValues(st), s)) : null;
  });
  return { data, source: source(qid) };
}

export function parseHeritage(rows: Binding[], file: FileResolver): Heritage[] {
  const sites: Heritage[] = [];
  for (const r of unique(rows, (row) => row.s?.value ?? '')) {
    const article = r.article?.value;
    const name = entityName(r.sLabel?.value, article);
    const url = safeUrl(article) ?? safeUrl(r.s?.value);
    if (!name || !url) continue;
    const point = /^Point\((-?[\d.eE+-]+) (-?[\d.eE+-]+)\)$/.exec(r.coord?.value ?? '');
    sites.push({
      name,
      url,
      image: file(r.img?.value),
      lat: point ? num(point[2]) : null,
      lon: point ? num(point[1]) : null,
    });
  }
  return sites;
}

export async function heritageSites(countryQid: string, opts: FetchOpts = {}): Promise<Sourced<Heritage[]>> {
  if (!isQid(countryQid)) return { data: null, source: source(countryQid) };
  const data = await cached(`heritage:${countryQid}`, { ttl: 7 * DAY, persist: true, signal: opts.signal }, async (s) => {
    const rows = await sparql(
      `SELECT ?s ?sLabel ?img ?coord ?article ?links WHERE {
  hint:Query hint:optimizer "None".
  ?s wdt:P1435 wd:Q9259 . ?s wdt:P17 wd:${countryQid} . ?s wikibase:sitelinks ?links .
  OPTIONAL { ?s wdt:P18 ?img } OPTIONAL { ?s wdt:P625 ?coord }
  ${ARTICLE('?s', '?article')}
  ${LABELS}
} ORDER BY DESC(?links) LIMIT 250`,
      s,
    );
    const top = unique(rows, (r) => r.s?.value ?? '').slice(0, 100);
    if (!top.length) return null;
    return parseHeritage(
      top,
      await resolveFiles(
        top.map((r) => r.img?.value),
        s,
      ),
    );
  });
  return { data, source: source(countryQid) };
}
