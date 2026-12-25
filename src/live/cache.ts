/** TTL cache in memory (optionally mirrored to localStorage) with shared in-flight requests. */
import { abortError } from './http';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

const PREFIX = 'wx.live.v1:';
const MAX_ENTRY_CHARS = 1_200_000;
const MAX_TOTAL_CHARS = 3_500_000;
const MAX_MEMORY_ENTRIES = 300;

interface Entry {
  /** Expiry, epoch ms. */
  x: number;
  d: unknown;
}

interface Flight {
  promise: Promise<unknown>;
  ctrl: AbortController;
  waiters: number;
}

const memory = new Map<string, Entry>();
const flights = new Map<string, Flight>();

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // blocked by privacy settings
  }
}

function readStored(key: string): Entry | null {
  try {
    const raw = storage()?.getItem(PREFIX + key);
    if (!raw) return null;
    const entry = JSON.parse(raw) as Entry;
    if (typeof entry?.x === 'number' && entry.x > Date.now()) return entry;
    storage()?.removeItem(PREFIX + key);
  } catch {
    /* corrupt or unavailable: treat as a miss */
  }
  return null;
}

/** Drops expired entries, then the soonest to expire, until `incoming` more characters fit under `cap`. */
function evict(store: Storage, incoming: number, cap: number): void {
  const mine: { key: string; size: number; x: number }[] = [];
  let total = 0;
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(PREFIX)) continue;
    const raw = store.getItem(key) ?? '';
    // Entries are written as {"x":<expiry>,"d":...}, so the expiry is readable without parsing.
    mine.push({ key, size: raw.length, x: Number(/^\{"x":(\d+)/.exec(raw)?.[1] ?? 0) });
    total += raw.length;
  }
  mine.sort((a, b) => a.x - b.x);
  for (const item of mine) {
    if (total + incoming <= cap && item.x > Date.now()) continue;
    store.removeItem(item.key);
    total -= item.size;
  }
}

function writeStored(key: string, entry: Entry, maxChars: number): void {
  const store = storage();
  if (!store) return;
  try {
    const raw = JSON.stringify({ x: entry.x, d: entry.d });
    if (raw.length > maxChars) return;
    store.removeItem(PREFIX + key);
    evict(store, raw.length, MAX_TOTAL_CHARS);
    try {
      store.setItem(PREFIX + key, raw);
    } catch {
      // Quota shared with the rest of the site: free half our budget and try once more.
      evict(store, raw.length, MAX_TOTAL_CHARS / 2);
      store.setItem(PREFIX + key, raw);
    }
  } catch {
    /* full or unavailable: the memory cache still works */
  }
}

function remember(key: string, entry: Entry): void {
  memory.delete(key);
  memory.set(key, entry);
  if (memory.size > MAX_MEMORY_ENTRIES) memory.delete(memory.keys().next().value as string);
}

interface CacheOpts {
  ttl: number;
  persist?: boolean;
  /** Largest serialised entry worth persisting. */
  maxChars?: number;
  signal?: AbortSignal;
}

/**
 * Returns the cached value or runs `load` once for all concurrent callers of `key`.
 * Each caller can abort on its own; the shared request is aborted only when nobody is left.
 * Failures are never cached.
 */
export function cached<T>(key: string, opts: CacheOpts, load: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const { ttl, persist, maxChars = MAX_ENTRY_CHARS, signal } = opts;
  if (signal?.aborted) return Promise.reject(abortError());

  let hit = memory.get(key) ?? null;
  if (hit && hit.x <= Date.now()) hit = null;
  if (!hit && persist) hit = readStored(key);
  if (hit) {
    remember(key, hit);
    return Promise.resolve(hit.d as T);
  }

  let flight = flights.get(key);
  if (!flight) {
    const ctrl = new AbortController();
    const created: Flight = { ctrl, waiters: 0, promise: Promise.resolve() };
    created.promise = load(ctrl.signal)
      .then((d) => {
        const entry = { x: Date.now() + ttl, d };
        remember(key, entry);
        if (persist) writeStored(key, entry, maxChars);
        return d;
      })
      .finally(() => {
        if (flights.get(key) === created) flights.delete(key);
      });
    flights.set(key, created);
    flight = created;
  }

  const shared = flight;
  shared.waiters++;
  return new Promise<T>((resolve, reject) => {
    let done = false;
    const onAbort = () => {
      if (done) return;
      done = true;
      reject(abortError());
      if (--shared.waiters === 0) {
        if (flights.get(key) === shared) flights.delete(key);
        shared.ctrl.abort();
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    shared.promise.then(
      (d) => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', onAbort);
        resolve(d as T);
      },
      (e) => {
        if (done) return;
        done = true;
        signal?.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

export function clearMemoryCache(): void {
  memory.clear();
  flights.clear();
}
