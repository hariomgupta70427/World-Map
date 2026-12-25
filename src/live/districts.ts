import type { District, FetchOpts, Sourced } from '../lib/types';
import { cached, DAY } from './cache';
import { getJson } from './http';

interface Rows {
  results?: { bindings?: { d?: { value: string }; dLabel?: { value: string }; article?: { value: string } }[] };
}

/** Districts hang off a state directly, or through a division in between. */
const query = (qid: string) => `SELECT DISTINCT ?d ?dLabel ?article WHERE {
  { wd:${qid} wdt:P150 ?d } UNION { wd:${qid} wdt:P150/wdt:P150 ?d } UNION { ?d wdt:P131 wd:${qid} } UNION { ?m wdt:P131 wd:${qid} . ?d wdt:P131 ?m }
  ?d wdt:P31 ?t . hint:Prior hint:runLast false .
  ?t wdt:P279* wd:Q1149652 . hint:Prior hint:gearing 'forward' .
  FILTER NOT EXISTS { ?d wdt:P576 ?end }
  OPTIONAL { ?article schema:about ?d ; schema:isPartOf <https://en.wikipedia.org/> }
  SERVICE wikibase:label { bd:serviceParam wikibase:language 'en'. }
}`;

export function parseDistricts(rows: NonNullable<NonNullable<Rows['results']>['bindings']>): District[] {
  const out = new Map<string, District>();
  for (const row of rows) {
    const item = row.d?.value ?? '';
    const label = row.dLabel?.value ?? '';
    const qid = item.slice(item.lastIndexOf('/') + 1);
    // Wikidata answers with the bare id when an item has no English name.
    if (!/^Q\d+$/.test(qid) || !label || /^Q\d+$/.test(label)) continue;
    const article = row.article?.value;
    out.set(qid, {
      qid,
      name: label.replace(/\s+district$/i, ''),
      url: article?.startsWith('https://en.wikipedia.org/') ? article : `https://www.wikidata.org/wiki/${qid}`,
    });
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** Current districts of an Indian state or union territory. */
export async function districts(stateQid: string, opts: FetchOpts = {}): Promise<Sourced<District[]>> {
  const source = { name: 'Wikidata', url: `https://www.wikidata.org/wiki/${encodeURIComponent(stateQid)}` };
  if (!/^Q\d+$/.test(stateQid)) return { data: null, source };
  const data = await cached(`districts:${stateQid}`, { ttl: 7 * DAY, persist: true, signal: opts.signal }, async (signal) => {
    const url = `https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(query(stateQid))}`;
    const body = await getJson<Rows>(url, { signal });
    return parseDistricts(body?.results?.bindings ?? []);
  });
  return { data, source };
}
