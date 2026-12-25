import { Search as SearchIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Atlas } from './data';
import { compact, flagUrl } from './util';

export type Found =
  | { kind: 'country'; id: string }
  | { kind: 'region'; country: string; id: string }
  | { kind: 'city'; country: string; lon: number; lat: number; name: string };

interface Row {
  key: string;
  name: string;
  detail: string;
  iso2: string;
  target: Found;
  rank: number;
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function search(atlas: Atlas, query: string, limit = 12): Row[] {
  const q = fold(query.trim());
  const rows: Row[] = [];
  const score = (name: string, bias: number) => {
    const n = fold(name);
    if (n === q) return bias;
    if (n.startsWith(q)) return bias + 1;
    if (n.includes(` ${q}`)) return bias + 2;
    if (q.length > 2 && n.includes(q)) return bias + 3;
    return -1;
  };
  if (!q) {
    for (const id of ['IND', 'JPN', 'BRA', 'ISL', 'EGY', 'USA']) {
      const c = atlas.byId.get(id);
      if (c) rows.push({ key: c.id, name: c.name, detail: c.capital[0] ?? c.region, iso2: c.iso2, target: { kind: 'country', id }, rank: 0 });
    }
    return rows;
  }
  for (const c of atlas.countries) {
    const names = [c.name, c.official, c.iso3, c.iso2, ...c.native.map((n) => n.name), ...c.capital];
    let best = -1;
    for (let i = 0; i < names.length; i++) {
      // Two and three letter codes only match exactly.
      if ((i === 2 || i === 3) && fold(names[i]) !== q) continue;
      const s = score(names[i], i < 2 ? 0 : 0.5);
      if (s >= 0 && (best < 0 || s < best)) best = s;
    }
    if (best >= 0) {
      rows.push({
        key: c.id,
        name: c.name,
        detail: c.capital.some((cap) => score(cap, 0) >= 0 && score(c.name, 0) < 0) ? `Capital: ${c.capital[0]}` : c.subregion || c.region,
        iso2: c.iso2,
        target: { kind: 'country', id: c.id },
        rank: best,
      });
    }
  }
  for (const r of atlas.regions) {
    const s = score(r.n, 0.6);
    if (s < 0) continue;
    const c = atlas.byId.get(r.c);
    rows.push({
      key: `${r.c}/${r.id}`,
      name: r.n,
      detail: `Region of ${c?.name ?? r.c}`,
      iso2: c?.iso2 ?? '',
      target: { kind: 'region', country: r.c, id: r.id },
      // India first when names collide, then others.
      rank: s + (r.c === 'IND' ? -0.1 : 0),
    });
  }
  let cities = 0;
  for (const p of atlas.places) {
    const s = score(p.n, 0.8);
    if (s < 0) continue;
    const c = atlas.byId.get(p.c);
    rows.push({
      key: `${p.n}:${p.lat},${p.lon}`,
      name: p.n,
      detail: `City in ${[p.r, c?.name].filter(Boolean).join(', ')}${p.pop > 0 ? ` · ${compact(p.pop)}` : ''}`,
      iso2: c?.iso2 ?? '',
      target: { kind: 'city', country: p.c, lon: p.lon, lat: p.lat, name: p.n },
      rank: s,
    });
    if (++cities > 40) break;
  }
  return rows.sort((a, b) => a.rank - b.rank).slice(0, limit);
}

export function SearchDialog({ atlas, open, onClose, onPick }: { atlas: Atlas; open: boolean; onClose: () => void; onPick: (f: Found) => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const rows = useMemo(() => (open ? search(atlas, query) : []), [atlas, query, open]);

  useEffect(() => {
    if (open && !ref.current?.open) {
      setQuery('');
      setIndex(0);
      ref.current?.showModal();
    }
    if (!open && ref.current?.open) ref.current.close();
  }, [open]);

  useEffect(() => {
    document.getElementById(`hit-${index}`)?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const choose = (row: Row | undefined) => {
    if (!row) return;
    // Close first, so the dialog no longer makes the panel inert when it takes focus.
    ref.current?.close();
    onClose();
    onPick(row.target);
  };

  return (
    <dialog ref={ref} className="search" onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} aria-label="Search places">
      <div className="search-field">
        <SearchIcon size={20} aria-hidden />
        <input
          autoFocus
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="hits"
          aria-activedescendant={rows.length ? `hit-${index}` : undefined}
          placeholder="Country, state or city"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setIndex((i) => Math.min(rows.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setIndex((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(rows[index]);
            }
          }}
        />
        <button type="button" className="kbd" onClick={onClose}>
          Esc
        </button>
      </div>
      <p className="sr" role="status">
        {query ? (rows.length ? `${rows.length} places found` : 'No matches') : ''}
      </p>
      <ul id="hits" role="listbox" aria-label="Places">
        {rows.map((row, i) => (
          <li key={row.key} id={`hit-${i}`} role="option" aria-selected={i === index} onPointerMove={() => setIndex(i)} onClick={() => choose(row)}>
            {row.iso2 ? <img src={flagUrl(row.iso2, 40)} alt="" /> : <span className="noimg" />}
            <span>{row.name}</span>
            <small>{row.detail}</small>
          </li>
        ))}
        {query && !rows.length && <li className="none">No place matches “{query}”.</li>}
      </ul>
    </dialog>
  );
}
