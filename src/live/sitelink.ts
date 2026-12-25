import type { FetchOpts, Sourced } from '../lib/types';
import { cached, DAY } from './cache';
import { getJson } from './http';

interface Entities {
  entities?: Record<string, { sitelinks?: { enwiki?: { title?: string } } }>;
}

/** The English Wikipedia article that Wikidata ties to an item, which beats guessing by name. */
export async function wikiTitle(qid: string, opts: FetchOpts = {}): Promise<Sourced<string>> {
  const source = { name: 'Wikidata', url: `https://www.wikidata.org/wiki/${encodeURIComponent(qid)}` };
  if (!/^Q\d+$/.test(qid)) return { data: null, source };
  const data = await cached(`title:${qid}`, { ttl: 7 * DAY, persist: true, signal: opts.signal }, async (signal) => {
    const url = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=sitelinks&sitefilter=enwiki&format=json&origin=*`;
    const body = await getJson<Entities>(url, { signal });
    return body?.entities?.[qid]?.sitelinks?.enwiki?.title ?? null;
  });
  return { data, source };
}
