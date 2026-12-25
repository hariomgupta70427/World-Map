/** Every string from a source is untrusted: these helpers reduce it to plain text or a safe URL. */

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Strips markup and control characters, collapses whitespace. Non-strings become ''. */
export function cleanText(value: unknown, max = 4000): string {
  if (typeof value !== 'string') return '';
  const text = value
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/?[a-z!][^>]*>/gi, '')
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, (_, name: string) => ENTITIES[name])
    // Controls and bidi overrides. Zero-width joiners stay: Indic and Persian text needs them.
    .replace(/[\u0000-\u001f\u007f\u200b\u2028\u2029\u202a-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** Hosts known to serve the same resource over https. */
const UPGRADABLE = /(^|\.)(wikipedia\.org|wikimedia\.org|wikidata\.org|openlibrary\.org|usgs\.gov|nasa\.gov)$/i;

/** Returns an https URL, upgrading where the host is known to support it; otherwise null. */
export function safeUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  let raw = value.trim();
  if (raw.startsWith('//')) raw = `https:${raw}`;
  try {
    const url = new URL(raw);
    if (url.username || url.password) return null;
    if (url.protocol === 'http:' && UPGRADABLE.test(url.hostname)) url.protocol = 'https:';
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** Removes Wikimedia's tracking query string from a media URL. */
export function mediaUrl(value: unknown): string | null {
  const safe = safeUrl(value);
  return safe ? safe.replace(/\?utm_[^#]*$/, '') : null;
}

export function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function unique<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const k = key(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
