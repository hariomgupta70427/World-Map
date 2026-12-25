import { useEffect, useState } from 'react';
import type { Topology } from 'topojson-specification';
import type { Country, Place, RegionIndexEntry } from '../lib/types';

const base = import.meta.env.BASE_URL;
const cache = new Map<string, Promise<unknown>>();

function loadJson<T>(path: string): Promise<T> {
  let hit = cache.get(path);
  if (!hit) {
    hit = fetch(base + path).then((r) => {
      if (!r.ok) throw new Error(`${path} failed to load (${r.status})`);
      return r.json();
    });
    hit.catch(() => cache.delete(path));
    cache.set(path, hit);
  }
  return hit as Promise<T>;
}

export const loadRegions = (file: string) => loadJson<Topology>(file);

export interface Atlas {
  countries: Country[];
  byId: Map<string, Country>;
  places: Place[];
  regions: RegionIndexEntry[];
}

const EMPTY: Atlas = { countries: [], byId: new Map(), places: [], regions: [] };

/** Countries arrive first (the dossier needs them); search indexes follow. */
export function useAtlas() {
  const [atlas, setAtlas] = useState<Atlas>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadJson<Country[]>('data/countries.json').then(
      (countries) => {
        if (!alive) return;
        setAtlas((a) => ({ ...a, countries, byId: new Map(countries.map((c) => [c.id, c])) }));
      },
      (e: Error) => alive && setError(e.message),
    );
    // Cities and state names are only needed for search and close zoom, so they wait their turn.
    const later = () => {
      loadJson<Place[]>('data/places.json').then((places) => alive && setAtlas((a) => ({ ...a, places })), () => undefined);
      loadJson<RegionIndexEntry[]>('data/regions-index.json').then(
        (regions) => alive && setAtlas((a) => ({ ...a, regions })),
        () => undefined,
      );
    };
    const idle = window.requestIdleCallback ? window.requestIdleCallback(later, { timeout: 2500 }) : window.setTimeout(later, 1200);
    return () => {
      alive = false;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
    };
  }, []);
  return { atlas, error };
}
