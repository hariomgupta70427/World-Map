import { useCallback, useEffect, useRef, useState } from 'react';
import type { FetchOpts, Sourced } from '../lib/types';

export const compact = (v: number, digits = 1) =>
  new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: digits }).format(v);

export const full = (v: number, digits = 0) => new Intl.NumberFormat(undefined, { maximumFractionDigits: digits }).format(v);

export const flagUrl = (iso2: string, width: 40 | 80 | 160 | 640 | 1280 = 160) =>
  iso2 ? `https://flagcdn.com/w${width}/${iso2.toLowerCase()}.png` : '';

export function localTime(zone: string, date: Date, opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }) {
  try {
    return new Intl.DateTimeFormat(undefined, { timeZone: zone, ...opts }).format(date);
  } catch {
    return '';
  }
}

/** Minutes a zone is ahead of UTC at `date`. */
export function zoneOffset(zone: string, date: Date) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(date);
    const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
    const wall = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
    return Math.round((wall - date.getTime()) / 60000);
  } catch {
    return 0;
  }
}

export function offsetLabel(minutes: number) {
  const sign = minutes < 0 ? '−' : '+';
  const a = Math.abs(minutes);
  return `UTC${sign}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
}

export function useNow(interval = 1000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), interval);
    return () => window.clearInterval(id);
  }, [interval]);
  return now;
}

export type Live<T> =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'ready'; value: Sourced<T> }
  | { state: 'error'; message: string };

/** Run one live-data call, abort it when the key changes, and allow retry. */
export function useLive<T>(key: string | null, call: (opts: FetchOpts) => Promise<Sourced<T>>) {
  const [result, setResult] = useState<{ key: string | null; live: Live<T> }>({ key: null, live: { state: 'idle' } });
  const [attempt, setAttempt] = useState(0);
  const callRef = useRef(call);
  callRef.current = call;

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    setResult({ key, live: { state: 'loading' } });
    callRef.current({ signal: controller.signal }).then(
      (value) => {
        if (!controller.signal.aborted) setResult({ key, live: { state: 'ready', value } });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const message = !navigator.onLine
          ? 'You are offline.'
          : error instanceof Error && error.message
            ? error.message
            : 'The source did not answer.';
        setResult({ key, live: { state: 'error', message } });
      },
    );
    return () => controller.abort();
  }, [key, attempt]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  const live: Live<T> = key === null ? { state: 'idle' } : result.key === key ? result.live : { state: 'loading' };
  return [live, retry] as const;
}

/** True once the element has come near the viewport; used to fetch sections only when read. */
export function useSeen<T extends HTMLElement>(resetKey: string) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState<string | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(resetKey);
          io.disconnect();
        }
      },
      { rootMargin: '240px' },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [resetKey]);
  return [ref, seen === resetKey] as const;
}

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setMatch(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}
