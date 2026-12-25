import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cached, clearMemoryCache } from './cache';
import { createQueue, getJson, LiveError, retryDelay } from './http';

beforeEach(() => clearMemoryCache());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function fakeStorage() {
  const store = new Map<string, string>();
  return {
    store,
    api: {
      get length() {
        return store.size;
      },
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  };
}

describe('cached', () => {
  it('shares one load and survives one caller aborting', async () => {
    let finish!: (v: string) => void;
    let shared!: AbortSignal;
    const load = vi.fn((signal: AbortSignal) => {
      shared = signal;
      return new Promise<string>((resolve) => (finish = resolve));
    });
    const quitter = new AbortController();
    const first = cached('k', { ttl: 1000, signal: quitter.signal }, load);
    const second = cached('k', { ttl: 1000 }, load);
    quitter.abort();
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    expect(shared.aborted).toBe(false);
    finish('ok');
    await expect(second).resolves.toBe('ok');
    await expect(cached('k', { ttl: 1000 }, load)).resolves.toBe('ok');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('aborts the shared load when every caller has left', async () => {
    let shared!: AbortSignal;
    const ctrl = new AbortController();
    const p = cached('k', { ttl: 1000, signal: ctrl.signal }, (signal) => {
      shared = signal;
      return new Promise<never>(() => {});
    });
    ctrl.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(shared.aborted).toBe(true);
  });

  it('does not cache failures', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue('fine');
    await expect(cached('k', { ttl: 1000 }, load)).rejects.toThrow('boom');
    await expect(cached('k', { ttl: 1000 }, load)).resolves.toBe('fine');
  });

  it('still works when storage is full or throws', async () => {
    vi.stubGlobal('localStorage', {
      length: 0,
      key: () => null,
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
      removeItem: () => {},
    });
    await expect(cached('p', { ttl: 1000, persist: true }, async () => 7)).resolves.toBe(7);
  });

  it('persists and reads back, but skips oversized entries', async () => {
    const { store, api } = fakeStorage();
    vi.stubGlobal('localStorage', api);
    await cached('p', { ttl: 60_000, persist: true }, async () => ({ a: 1 }));
    await cached('big', { ttl: 60_000, persist: true, maxChars: 100 }, async () => 'x'.repeat(200));
    expect(store.size).toBe(1);
    clearMemoryCache();
    const load = vi.fn();
    await expect(cached('p', { ttl: 60_000, persist: true }, load)).resolves.toEqual({ a: 1 });
    expect(load).not.toHaveBeenCalled();
  });
});

describe('getJson', () => {
  it('returns null for 204 and listed empty statuses', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response('x', { status: 404 }));
    vi.stubGlobal('fetch', fetch);
    await expect(getJson('https://a.example/')).resolves.toBeNull();
    await expect(getJson('https://a.example/', { emptyOn: [404] })).resolves.toBeNull();
  });

  it('throws typed errors', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response('x', { status: 500 })).mockRejectedValueOnce(new TypeError('offline'));
    vi.stubGlobal('fetch', fetch);
    await expect(getJson('https://a.example/')).rejects.toMatchObject({ kind: 'http', status: 500 });
    await expect(getJson('https://a.example/')).rejects.toBeInstanceOf(LiveError);
  });

  it('retries once on 429 after Retry-After', async () => {
    vi.useFakeTimers();
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '1' } }))
      .mockResolvedValueOnce(new Response('{"ok":true}'));
    vi.stubGlobal('fetch', fetch);
    const result = getJson('https://a.example/');
    await vi.advanceTimersByTimeAsync(1000);
    await expect(result).resolves.toEqual({ ok: true });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reports a timeout', async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      'fetch',
      (_: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('x', 'AbortError')))),
    );
    const result = expect(getJson('https://a.example/', { timeout: 50 })).rejects.toMatchObject({ kind: 'timeout' });
    await vi.advanceTimersByTimeAsync(50);
    await result;
  });

  it('reads Retry-After in both forms', () => {
    expect(retryDelay('3')).toBe(3000);
    expect(retryDelay(null)).toBe(2000);
    expect(retryDelay('9999')).toBe(20_000);
  });
});

describe('createQueue', () => {
  it('limits concurrency and lets a waiting task be cancelled', async () => {
    const run = createQueue(1);
    let release!: () => void;
    let running = 0;
    let peak = 0;
    const track = async (wait: Promise<void>) => {
      peak = Math.max(peak, ++running);
      await wait;
      running--;
    };
    const first = run(() => track(new Promise<void>((resolve) => (release = resolve))));
    const ctrl = new AbortController();
    const cancelled = run(() => track(Promise.resolve()), ctrl.signal);
    const third = run(() => track(Promise.resolve()));
    ctrl.abort();
    await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
    release();
    await Promise.all([first, third, run(() => track(Promise.resolve()))]);
    expect(peak).toBe(1);
  });
});
