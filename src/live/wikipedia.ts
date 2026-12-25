import type { FetchOpts, Sourced, WikiImage, WikiSection, WikiSummary } from '../lib/types';
import { cached, HOUR } from './cache';
import { getJson } from './http';
import { cleanText, mediaUrl, safeUrl, unique } from './text';

const REST = 'https://en.wikipedia.org/api/rest_v1/page';
const ACTION = 'https://en.wikipedia.org/w/api.php?action=query&format=json&formatversion=2&origin=*';

const articleUrl = (title: string) => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
const restTitle = (title: string) => encodeURIComponent(title.trim().replace(/ /g, '_'));
const source = (title: string) => ({ name: 'Wikipedia', url: articleUrl(title.trim()) });

/* ---------------------------------------------------------------- filtering */

const SKIP_NAME =
  /\.svg$|\b(flags?|locator|location|orthographic|projection|maps?|coat of arms|emblem|seal of|logo|icons?|symbol|pictogram|signature|k[oö]ppen|climate|density|pyramid|chart|graph|diagram)\b/i;

/** True for flags, maps, seals, charts and other non-photographs. */
export function isDecorativeImage(fileName: string): boolean {
  let name = fileName;
  try {
    name = decodeURIComponent(fileName);
  } catch {
    /* keep as is */
  }
  return SKIP_NAME.test(name.replace(/^File:/i, '').replace(/_/g, ' '));
}

/* ---------------------------------------------------------------- summary */

interface RawSummary {
  title?: string;
  description?: string;
  extract?: string;
  thumbnail?: { source?: string };
  originalimage?: { width?: number };
  content_urls?: { desktop?: { page?: string } };
}

export function parseSummary(raw: RawSummary | null): WikiSummary | null {
  if (!raw?.title || !raw.extract) return null;
  let image: string | null = null;
  const thumb = mediaUrl(raw.thumbnail?.source);
  if (thumb) {
    const file = thumb.split('/').pop() ?? '';
    // Thumbnail names look like "330px-Flag_of_Japan.svg.png".
    const original = file.replace(/^\d+px-/, '').replace(/\.svg\.png$/i, '.svg');
    if (!isDecorativeImage(original)) {
      const wide = (raw.originalimage?.width ?? 0) > 960;
      image = wide ? thumb.replace(/\/\d+px-/, '/960px-') : thumb;
    }
  }
  return {
    title: cleanText(raw.title, 200),
    description: cleanText(raw.description, 300),
    extract: cleanText(raw.extract, 6000),
    image,
    url: safeUrl(raw.content_urls?.desktop?.page) ?? articleUrl(raw.title),
  };
}

export async function wikiSummary(title: string, opts: FetchOpts = {}): Promise<Sourced<WikiSummary>> {
  if (!title.trim()) return { data: null, source: source('Main Page') };
  const data = await cached(`sum:${title}`, { ttl: HOUR, signal: opts.signal }, async (signal) =>
    parseSummary(await getJson<RawSummary>(`${REST}/summary/${restTitle(title)}`, { signal, emptyOn: [404] })),
  );
  return { data, source: data ? { name: 'Wikipedia', url: data.url } : source(title) };
}

/* ---------------------------------------------------------------- sections */

const SKIP_SECTION =
  /^(references|notes|see also|external links|further reading|bibliography|citations|sources|footnotes|gallery|works cited|general (and cited )?references)$/i;

/** Splits a plain-text extract with "== Heading ==" markers into its top-level sections. */
export function parseSections(extract: string): WikiSection[] {
  const sections: WikiSection[] = [];
  let current: WikiSection | null = null;
  for (const line of extract.split('\n')) {
    const heading = /^(={2,6})\s*(.*?)\s*\1\s*$/.exec(line);
    if (heading) {
      if (heading[1].length === 2) {
        const title = cleanText(heading[2], 200);
        current = SKIP_SECTION.test(title) ? null : { title, paragraphs: [] };
        if (current) sections.push(current);
      }
      continue; // sub-headings are dropped, their text stays with the parent
    }
    // Math is exported as a run of one-symbol lines around "{\displaystyle ...}".
    if (!current || line.includes('{\\displaystyle') || line.trim().length < 3) continue;
    const text = cleanText(line.replace(/\[(\d+|note \d+|citation needed)\]/gi, ''));
    if (text) current.paragraphs.push(text);
  }
  return sections.filter((s) => s.paragraphs.length > 0);
}

interface RawExtract {
  query?: { pages?: { extract?: string }[] };
}

export async function wikiSections(title: string, opts: FetchOpts = {}): Promise<Sourced<WikiSection[]>> {
  if (!title.trim()) return { data: null, source: source('Main Page') };
  const data = await cached(`sec:${title}`, { ttl: HOUR, signal: opts.signal }, async (signal) => {
    const url = `${ACTION}&prop=extracts&explaintext=1&exsectionformat=wiki&redirects=1&titles=${encodeURIComponent(title)}`;
    const raw = await getJson<RawExtract>(url, { signal });
    const sections = parseSections(raw?.query?.pages?.[0]?.extract ?? '');
    return sections.length ? sections : null;
  });
  return { data, source: source(title) };
}

/* ---------------------------------------------------------------- images */

interface RawMediaList {
  items?: { title?: string; type?: string; showInGallery?: boolean; caption?: { text?: string } }[];
}

interface RawImageInfo {
  query?: {
    pages?: {
      title?: string;
      imageinfo?: { url?: string; thumburl?: string; width?: number; height?: number; mime?: string; descriptionurl?: string }[];
    }[];
  };
}

export function pickMedia(raw: RawMediaList | null, limit = 40): { title: string; caption: string }[] {
  const picked = (raw?.items ?? [])
    .filter((i) => i.type === 'image' && i.showInGallery !== false && !!i.title && !isDecorativeImage(i.title))
    .map((i) => ({ title: i.title!.replace(/_/g, ' '), caption: cleanText(i.caption?.text, 300) }));
  return unique(picked, (i) => i.title).slice(0, limit);
}

export function buildImages(media: { title: string; caption: string }[], info: RawImageInfo | null): WikiImage[] {
  const byTitle = new Map((info?.query?.pages ?? []).map((p) => [p.title ?? '', p.imageinfo?.[0]]));
  const images: WikiImage[] = [];
  for (const item of media) {
    const meta = byTitle.get(item.title);
    if (!meta || !/^image\/(jpe?g|png|webp|gif|tiff)$/i.test(meta.mime ?? '')) continue;
    if ((meta.width ?? 0) < 300 || (meta.height ?? 0) < 200) continue;
    const thumb = mediaUrl(meta.thumburl);
    const original = mediaUrl(meta.url);
    const page = safeUrl(meta.descriptionurl);
    if (!thumb || !original || !page) continue;
    // Wikimedia serves only fixed thumbnail widths; never ask for more than the original has.
    const full = meta.width! > 1280 && /\/500px-/.test(thumb) ? thumb.replace('/500px-', '/1280px-') : original;
    const fallback = cleanText(item.title.replace(/^File:/i, '').replace(/\.\w+$/, ''), 200);
    images.push({ thumb, full, caption: item.caption || fallback, page });
  }
  return images;
}

export async function wikiImages(title: string, opts: FetchOpts = {}): Promise<Sourced<WikiImage[]>> {
  if (!title.trim()) return { data: null, source: source('Main Page') };
  const data = await cached(`img:${title}`, { ttl: HOUR, signal: opts.signal }, async (signal) => {
    const list = await getJson<RawMediaList>(`${REST}/media-list/${restTitle(title)}`, { signal, emptyOn: [404] });
    const media = pickMedia(list);
    if (!media.length) return null;
    const titles = media.map((m) => m.title).join('|');
    const url = `${ACTION}&prop=imageinfo&iiprop=url%7Csize%7Cmime&iiurlwidth=500&titles=${encodeURIComponent(titles)}`;
    const images = buildImages(media, await getJson<RawImageInfo>(url, { signal }));
    return images.length ? images : null;
  });
  return { data, source: source(title) };
}
