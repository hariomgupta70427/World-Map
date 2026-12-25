/** Network plumbing: timeouts, abort, 429 retry, request queue. */

const TIMEOUT_MS = 12_000;
const MAX_RETRY_WAIT_MS = 20_000;

type LiveErrorKind = 'network' | 'timeout' | 'http' | 'parse';

/** Thrown when a source cannot be reached or answers badly. "No data" is never an error. */
export class LiveError extends Error {
  readonly kind: LiveErrorKind;
  readonly host: string;
  readonly status: number | null;

  constructor(kind: LiveErrorKind, host: string, status: number | null = null) {
    super(`${host}: ${kind}${status ? ` ${status}` : ''}`);
    this.name = 'LiveError';
    this.kind = kind;
    this.host = host;
    this.status = status;
  }
}

export function abortError(): DOMException {
  return new DOMException('The request was aborted.', 'AbortError');
}

export function isAbort(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError';
}

interface GetOpts {
  signal?: AbortSignal;
  timeout?: number;
  /** HTTP statuses that mean "the source has nothing": resolve null instead of throwing. */
  emptyOn?: number[];
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(abortError());
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Retry-After is seconds or an HTTP date. Browsers often hide it cross-origin, hence the default. */
export function retryDelay(header: string | null, now = Date.now()): number {
  if (!header) return 2000;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - now;
  if (!Number.isFinite(ms)) return 2000;
  return Math.min(Math.max(ms, 500), MAX_RETRY_WAIT_MS);
}

async function attempt(url: string, opts: GetOpts): Promise<{ status: number; retryAfter: string | null; body: unknown }> {
  const host = new URL(url).hostname;
  if (opts.signal?.aborted) throw abortError();
  const ctrl = new AbortController();
  let timedOut = false;
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort();
  }, opts.timeout ?? TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    const retryAfter = res.headers.get('retry-after');
    if (!res.ok || res.status === 204) return { status: res.status, retryAfter, body: null };
    const text = await res.text();
    if (!text.trim()) return { status: 204, retryAfter, body: null };
    try {
      return { status: res.status, retryAfter, body: JSON.parse(text) };
    } catch {
      throw new LiveError('parse', host, res.status);
    }
  } catch (e) {
    if (e instanceof LiveError) throw e;
    if (opts.signal?.aborted) throw abortError();
    throw new LiveError(timedOut ? 'timeout' : 'network', host);
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/** GET JSON. Resolves null for an empty body or an `emptyOn` status; retries once on 429. */
export async function getJson<T = unknown>(url: string, opts: GetOpts = {}): Promise<T | null> {
  let res = await attempt(url, opts);
  if (res.status === 429) {
    await sleep(retryDelay(res.retryAfter), opts.signal);
    res = await attempt(url, opts);
  }
  if (res.status === 204 || opts.emptyOn?.includes(res.status)) return null;
  if (res.status >= 400 || res.status < 200) throw new LiveError('http', new URL(url).hostname, res.status);
  return res.body as T;
}

/** Limits how many tasks run at once. Waiting time does not count against request timeouts. */
export function createQueue(concurrency: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) throw abortError();
    if (active >= concurrency) {
      // The finishing task hands its slot straight to the next waiter, so `active` stays put.
      await new Promise<void>((resolve, reject) => {
        const start = () => {
          signal?.removeEventListener('abort', cancel);
          resolve();
        };
        const cancel = () => {
          const i = waiting.indexOf(start);
          if (i >= 0) waiting.splice(i, 1);
          reject(abortError());
        };
        waiting.push(start);
        signal?.addEventListener('abort', cancel, { once: true });
      });
    } else {
      active++;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
}
