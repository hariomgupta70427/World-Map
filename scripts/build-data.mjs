#!/usr/bin/env node
/**
 * Builds public/data/* from open data. Downloads only the source files that are missing, then
 * rebuilds every output, so running it twice gives the same result. Sources are never modified.
 * Contract: src/lib/types.ts.  Usage: npm run data
 */
import { mkdir, readFile, writeFile, rename, rm, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology } from 'topojson-server';
import { feature, merge } from 'topojson-client';
import {
  RAD, polygonsOf, ringBox, ringArea, polygonKm2, inRings, locator, largestPolygon, labelPoint,
  mainBounds, dropSpecks, buildTopology, addLabels,
} from './geometry.mjs';
import { readShapefile } from './shapefile.mjs';
import * as T from './data-tables.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data-raw');
const DATA = join(ROOT, 'public', 'data');
/** Source images; `npm run textures` turns them into the files the app serves. */
const TEXTURES = join(RAW, 'textures');

const NE = 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson';
const GLOBE = 'https://unpkg.com/three-globe/example';
/** India's states and union territories: DataMeet India community, CC BY 4.0. */
const DATAMEET = 'https://raw.githubusercontent.com/datameet/maps/master/States';
const STATES_DIR = join(RAW, 'datameet');
const SOURCES = [
  [RAW, `${NE}/ne_10m_admin_0_countries_ind.geojson`],
  [RAW, `${NE}/ne_10m_admin_1_states_provinces.geojson`],
  [RAW, `${NE}/ne_10m_populated_places_simple.geojson`],
  ...['shp', 'dbf', 'shx', 'prj'].map((ext) => [STATES_DIR, `${DATAMEET}/Admin2.${ext}`]),
  [RAW, 'https://raw.githubusercontent.com/mledoze/countries/master/countries.json'],
  ...['img/earth-blue-marble.jpg', 'img/earth-night.jpg', 'img/earth-topology.png', 'img/earth-water.png', 'clouds/clouds.png']
    .map((p) => [TEXTURES, `${GLOBE}/${p}`]),
];

const log = (...a) => console.log('[data]', ...a);
const exists = (p) => access(p).then(() => true, () => false);

async function fetchMissing() {
  for (const [dir, url] of SOURCES) {
    const file = join(dir, url.split('/').pop());
    if (await exists(file)) continue;
    log('downloading', url);
    const res = await fetch(url, { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}: ${url}`);
    await mkdir(dir, { recursive: true });
    await writeFile(`${file}.part`, Buffer.from(await res.arrayBuffer()));
    await rename(`${file}.part`, file);
  }
}

const readRaw = async (name) => JSON.parse(await readFile(join(RAW, name), 'utf8'));

async function write(path, value) {
  const text = JSON.stringify(value);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
  return Buffer.byteLength(text);
}

const plain = (s) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const slug = (s) => (s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x';
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/* ================================================================ countries */

const countryIdOf = (p) => T.ID_ALIASES[p.ADM0_A3] ?? (p.ISO_A3 !== '-99' ? p.ISO_A3 : p.ADM0_A3);

function buildWorld(a0) {
  const features = a0.features
    .map((f) => ({
      type: 'Feature',
      properties: { id: countryIdOf(f.properties), name: '' },
      geometry: dropSpecks(f.geometry, { minKm2: 260, keep: 8 }),
      ne: f.properties,
    }))
    .sort((a, b) => a.properties.id.localeCompare(b.properties.id));
  const ids = new Set(features.map((f) => f.properties.id));
  if (ids.size !== features.length) throw new Error('duplicate country ids');
  return features;
}

function zonesFor(id, iso2) {
  let zones = T.ZONES_NO_ISO[id] ?? [];
  if (iso2) {
    const locale = new Intl.Locale(`und-${iso2}`);
    const list = locale.getTimeZones?.() ?? locale.timeZones ?? [];
    zones = list.map((z) => T.ZONE_RENAMES[z] ?? z);
  }
  const first = T.CAPITAL_ZONE[id];
  return first && zones.includes(first) ? [first, ...zones.filter((z) => z !== first)] : [...zones];
}

function callingCodes(idd) {
  if (!idd?.root) return [];
  const suffixes = idd.suffixes ?? [];
  return suffixes.length && suffixes.length <= 3 ? suffixes.map((s) => idd.root + s) : [idd.root];
}

function nativeNames(id, native = {}) {
  const first = T.NATIVE_FIRST[id] ?? [];
  const langs = [...first.filter((l) => native[l]), ...Object.keys(native).filter((l) => !first.includes(l))];
  return langs.map((lang) => ({ lang, name: native[lang].common, official: native[lang].official }));
}

function buildCountry(f, m, places) {
  const p = f.ne;
  const id = f.properties.id;
  const iso2 = m?.cca2 ?? '';
  const name = m?.name.common ?? p.NAME_EN ?? p.NAME_LONG;
  const capital = (m?.capital ?? []).filter(Boolean);
  const local = places.filter((x) => x.adm === id);
  const want = plain(T.CAPITAL_ALIASES[capital[0]] ?? capital[0]);
  const cap = want
    ? local.find((x) => [x.p.name, x.p.nameascii, x.p.namealt, x.p.namepar].some((n) => plain(n) === want))
      ?? local.find((x) => x.p.adm0cap === 1 && (plain(x.p.name).includes(want) || want.includes(plain(x.p.name))))
    : undefined;
  const anchor = labelPoint(f.geometry);
  const continent = p.CONTINENT.startsWith('Seven seas') ? (m?.region || p.REGION_UN) : p.CONTINENT;
  return {
    id,
    iso2,
    iso3: m?.cca3 ?? '',
    name,
    official: m?.name.official ?? p.FORMAL_EN ?? name,
    native: nativeNames(id, m?.name.native),
    capital,
    capitalLatLng: cap ? [+cap.p.latitude.toFixed(4), +cap.p.longitude.toFixed(4)] : null,
    region: m?.region || p.REGION_UN || '',
    subregion: m?.subregion || p.SUBREGION || '',
    continent,
    languages: Object.values(m?.languages ?? {}),
    currencies: Object.entries(m?.currencies ?? {}).map(([code, c]) => ({ code, name: c.name, symbol: c.symbol ?? '' })),
    callingCodes: callingCodes(m?.idd),
    tld: m?.tld?.filter(Boolean) ?? [],
    borders: m?.borders ?? [],
    area: m && m.area > 0 ? m.area : null,
    population: p.POP_EST > 0 ? Math.round(p.POP_EST) : null,
    latlng: m?.latlng?.length === 2 ? m.latlng : [anchor[1], anchor[0]],
    bbox: mainBounds(f.geometry),
    independent: Boolean(m?.independent),
    unMember: Boolean(m?.unMember),
    landlocked: Boolean(m?.landlocked),
    flag: m?.flag ?? '',
    demonym: m?.demonyms?.eng?.m ?? '',
    timezones: zonesFor(id, iso2),
    qid: T.COUNTRY_QID[id] ?? p.WIKIDATAID ?? '',
    wiki: T.COUNTRY_WIKI[id] ?? p.NAME_EN ?? name,
    hasAdmin1: false,
  };
}

/** mledoze land borders, adjusted to the geometry actually drawn (India's official view). */
function fixBorders(countries, worldTopo) {
  const geometries = worldTopo.objects.countries.geometries;
  const touching = new Map(geometries.map((g) => [g.properties.id, new Set()]));
  const users = new Map();
  for (const g of geometries) {
    const walk = (a) => a.forEach((v) => {
      if (Array.isArray(v)) return walk(v);
      const i = v < 0 ? ~v : v;
      if (!users.has(i)) users.set(i, new Set());
      users.get(i).add(g.properties.id);
    });
    walk(g.arcs);
  }
  for (const set of users.values()) for (const a of set) for (const b of set) if (a !== b) touching.get(a).add(b);

  const sets = new Map(countries.map((c) => [c.id, new Set()]));
  const stand = { ESH: 'MAR', UNK: 'SRB' };
  for (const c of countries) {
    for (const raw of c.borders) {
      const other = stand[raw] ?? raw;
      if (other === c.id || !sets.has(other)) continue;
      // Where India's claim separates two countries, the drawn map has no shared border.
      const pair = [c.id, other].sort().join();
      if (pair === 'CHN,PAK' && !touching.get(c.id).has(other)) continue;
      sets.get(c.id).add(other);
      sets.get(other).add(c.id);
    }
  }
  if (touching.get('IND').has('AFG')) {
    sets.get('IND').add('AFG');
    sets.get('AFG').add('IND');
  }
  for (const c of countries) c.borders = [...sets.get(c.id)].sort();
}

/* ================================================================ India geometry */

const segKey = (a, b) => {
  const p = `${a[0]},${a[1]}`, q = `${b[0]},${b[1]}`;
  return p < q ? `${p}|${q}` : `${q}|${p}`;
};

/** Segments of `geometry` that other countries also use: the land border. */
function landBorder(geometry, others) {
  const points = new Set();
  for (const f of others) for (const p of polygonsOf(f.geometry)) for (const r of p) for (const c of r) points.add(`${c[0]},${c[1]}`);
  const segs = [];
  for (const p of polygonsOf(geometry)) {
    for (const r of p) {
      for (let i = 1; i < r.length; i++) {
        if (points.has(`${r[i - 1][0]},${r[i - 1][1]}`) && points.has(`${r[i][0]},${r[i][1]}`)) segs.push([r[i - 1], r[i]]);
      }
    }
  }
  return segs;
}

function segmentIndex(segs, cell = 0.25) {
  const grid = new Map();
  for (const s of segs) {
    const [w, so, e, n] = ringBox(s);
    for (let x = Math.floor(w / cell); x <= Math.floor(e / cell); x++) {
      for (let y = Math.floor(so / cell); y <= Math.floor(n / cell); y++) {
        const k = `${x},${y}`;
        if (!grid.has(k)) grid.set(k, []);
        grid.get(k).push(s);
      }
    }
  }
  /** Nearest point on the indexed segments within `radius` degrees. */
  return (pt, radius) => {
    let best = null, dist = radius;
    const k = Math.cos(pt[1] * RAD);
    const reach = Math.ceil(radius / cell) + 1;
    const cx = Math.floor(pt[0] / cell), cy = Math.floor(pt[1] / cell);
    for (let x = cx - reach; x <= cx + reach; x++) {
      for (let y = cy - reach; y <= cy + reach; y++) {
        for (const [a, b] of grid.get(`${x},${y}`) ?? []) {
          const dx = (b[0] - a[0]) * k, dy = b[1] - a[1];
          const t = Math.max(0, Math.min(1, ((pt[0] - a[0]) * k * dx + (pt[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
          const q = [a[0] + t * (b[0] - a[0]), a[1] + t * dy];
          const d = Math.hypot((q[0] - pt[0]) * k, q[1] - pt[1]);
          if (d < dist) [best, dist] = [q, d];
        }
      }
    }
    return best && { point: best, dist };
  };
}

const vertexKey = (c) => `${c[0].toFixed(5)},${c[1].toFixed(5)}`;

/** Vertices on the outer edge of a set of polygons that tile without gaps. */
function outerVertices(features) {
  const uses = new Map();
  const segs = [];
  for (const f of features) {
    for (const p of polygonsOf(f.geometry)) {
      for (const r of p) {
        for (let i = 1; i < r.length; i++) {
          const k = segKey(r[i - 1], r[i]);
          uses.set(k, (uses.get(k) ?? 0) + 1);
          segs.push([k, r[i - 1], r[i]]);
        }
      }
    }
  }
  return new Set(segs.filter(([k]) => uses.get(k) === 1).flatMap(([, a, c]) => [vertexKey(a), vertexKey(c)]));
}

/** Move India's international land border onto the one the world map draws. */
function snapToBorder(features, outer, nearest) {
  const snap = (c) => {
    const hit = nearest(c, 0.25);
    return hit ? hit.point.map((v) => +v.toFixed(6)) : c;
  };
  const ringOf = (ring) => {
    const out = [];
    for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i];
      const outerA = outer.has(vertexKey(a));
      out.push(outerA ? snap(a) : a);
      if (!outerA || !outer.has(vertexKey(b)) || !(nearest(a, 0.25) || nearest(b, 0.25))) continue;
      const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.02);
      // Walk each segment from the same end, so both users of a point agree.
      const [from, to] = a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]) ? [a, b] : [b, a];
      const points = [];
      for (let s = 1; s < steps; s++) points.push(snap([from[0] + ((to[0] - from[0]) * s) / steps, from[1] + ((to[1] - from[1]) * s) / steps]));
      out.push(...(from === a ? points : points.reverse()));
    }
    const clean = out.filter((c, i) => i === 0 || c[0] !== out[i - 1][0] || c[1] !== out[i - 1][1]);
    clean.push(clean[0]);
    return clean;
  };
  for (const f of features) {
    f.geometry = {
      type: 'MultiPolygon',
      coordinates: polygonsOf(f.geometry)
        .map((p) => p.map(ringOf).filter((r) => r.length >= 4))
        .filter((p) => p.length),
    };
  }
}

/** One outline per state or union territory, with its land border matched to the world layer. */
function indiaGeometry(states, a0) {
  const outlines = new Map();
  for (const f of states) {
    const state = T.INDIA_ALIASES[f.properties.ST_NM] ?? f.properties.ST_NM;
    if (!T.INDIA[state]) throw new Error(`unknown Indian state in source: ${state}`);
    outlines.set(state, { type: 'Feature', properties: { state }, geometry: f.geometry });
  }
  for (const state of Object.keys(T.INDIA)) {
    if (!outlines.has(state)) throw new Error(`no geometry for ${state}`);
  }
  const outer = outerVertices([...outlines.values()]);
  const india = a0.features.find((f) => f.properties.ADM0_A3 === 'IND');
  const nearest = segmentIndex(landBorder(india.geometry, a0.features.filter((f) => f !== india)));
  snapToBorder([...outlines.values()], outer, nearest);
  return outlines;
}

function dissolve(features) {
  const topo = topology({ all: { type: 'FeatureCollection', features } }, 1e7);
  const merged = merge(topo, topo.objects.all.geometries);
  // Source units do not tile perfectly; drop the sliver holes that leaves behind.
  merged.coordinates = merged.coordinates.map((p) => p.filter((r, i) => i === 0 || Math.abs(ringArea(r)) > 0.002));
  return merged;
}

/* ================================================================ admin-1 */

/**
 * Natural Earth's admin-1 layer draws de-facto control. Where a unit reaches into territory India's
 * official map shows as Indian, replace that stretch with the border the world layer draws.
 */
function clipToIndiaView(geometry, inIndia, nearIndiaEdge, ownRings) {
  const claimed = (c) => inIndia(c[0], c[1]) && !nearIndiaEdge(c, 0.02);
  const nearestOn = (ring, c) => {
    let best = 0, d = Infinity;
    for (let i = 0; i < ring.length; i++) {
      const v = Math.hypot(ring[i][0] - c[0], ring[i][1] - c[1]);
      if (v < d) [best, d] = [i, v];
    }
    return { i: best, d };
  };
  const walk = (ring, from, to, step) => {
    const n = ring.length - 1;
    const path = [];
    for (let i = from % n, guard = 0; guard <= n; i = (i + step + n) % n, guard++) {
      path.push(ring[i]);
      if (i === to % n) break;
    }
    return path;
  };
  const length = (path) => path.reduce((t, c, i) => (i ? t + Math.hypot(c[0] - path[i - 1][0], c[1] - path[i - 1][1]) : 0), 0);

  const clipRing = (ring) => {
    const open = ring.slice(0, -1);
    const flags = open.map(claimed);
    if (!flags.includes(true)) return ring;
    const start = flags.indexOf(false);
    if (start < 0) return null;
    const pts = [...open.slice(start), ...open.slice(0, start)];
    const bad = [...flags.slice(start), ...flags.slice(0, start)];
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      if (!bad[i]) {
        out.push(pts[i]);
        continue;
      }
      let j = i;
      while (j < pts.length && bad[j]) j++;
      const a = out.at(-1), b = pts[j % pts.length];
      let along = null, gap = Infinity;
      for (const own of ownRings) {
        const p = nearestOn(own, a), q = nearestOn(own, b);
        if (p.d + q.d >= gap) continue;
        const one = walk(own, p.i, q.i, 1), two = walk(own, p.i, q.i, -1);
        [along, gap] = [length(one) < length(two) ? one : two, p.d + q.d];
      }
      if (along && gap < 3) out.push(...along);
      i = j - 1;
    }
    out.push(out[0]);
    return out.length >= 4 ? out : null;
  };

  const polys = polygonsOf(geometry)
    .map((p) => p.map(clipRing))
    .filter((p) => p[0])
    .map((p) => p.filter(Boolean));
  return { type: 'MultiPolygon', coordinates: polys };
}

function assignUnits(a1, a0, countries) {
  const locate = locator(a0.features);
  const ids = new Set(countries.map((c) => c.id));
  const neToId = new Map(a0.features.map((f) => [f.properties.ADM0_A3, countryIdOf(f.properties)]));
  const india = a0.features.find((f) => f.properties.ADM0_A3 === 'IND');
  const inIndiaLocator = locator([india]);
  const inIndia = (x, y) => inIndiaLocator(x, y) !== null;
  const indiaEdge = segmentIndex(polygonsOf(india.geometry).flatMap((p) => p.flatMap((r) => r.slice(1).map((b, i) => [r[i], b]))));
  const ownRings = new Map(a0.features.map((f) => [countryIdOf(f.properties), polygonsOf(f.geometry).map((p) => p[0])]));
  const indiaNeighbours = new Set(countries.find((c) => c.id === 'IND').borders);

  const byCountry = new Map();
  const moved = [];
  for (const f of a1.features) {
    const p = f.properties;
    if (p.adm0_a3 === 'IND' || p.adm0_a3 === 'KAS') continue; // India comes from DataMeet
    if (!f.geometry || !(p.name_en ?? p.name ?? p.gn_name ?? p.woe_name)) continue; // a few unnamed islets
    const [x, y] = labelPoint(f.geometry);
    const listed = neToId.get(p.adm0_a3);
    const found = locate(x, y);
    const at = found && countryIdOf(found.properties);
    let id = listed;
    // Follow the drawn map for territories it places elsewhere (Crimea, Kosovo, PoK ...).
    if (at && at !== listed && (!listed || ['IND', 'UKR', 'SRB', 'MAR', 'CYP', 'SOM', 'KAZ'].includes(at))) {
      moved.push(`${p.adm0_a3}/${p.name_en ?? p.name} -> ${at}`);
      id = at;
    }
    if (!id || !ids.has(id) || id === 'IND') continue;
    let geometry = f.geometry;
    if (indiaNeighbours.has(id)) geometry = clipToIndiaView(geometry, inIndia, indiaEdge, ownRings.get(id));
    if (!polygonsOf(geometry).length) continue;
    if (!byCountry.has(id)) byCountry.set(id, []);
    byCountry.get(id).push({ type: 'Feature', properties: p, geometry });
  }
  log('admin-1 units moved to follow the drawn map:', moved.join('; '));
  return byCountry;
}

const TYPE_FIXES = { 'Captial District': 'Capital District', 'Automonous Region': 'Autonomous Region', Departamento: 'Department', 'Préfecture': 'Prefecture' };

function unitProps(cid, p) {
  const iso = /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(p.iso_3166_2 ?? '') && !/-X\d/.test(p.iso_3166_2) ? p.iso_3166_2 : '';
  const title = T.REGION_NAME[iso] ?? p.name_en ?? p.name ?? p.gn_name ?? p.woe_name;
  const name = cid === 'JPN' ? title.replace(/ Prefecture$/, '') : title;
  const lang = T.LOCAL_LANG[cid];
  const locals = (p.name_local ?? '').split('|').filter(Boolean);
  const rawType = (p.type_en ?? '').split('|')[0];
  const type = TYPE_FIXES[rawType] ?? (rawType === 'Metropolitan department' ? 'Department' : rawType || 'Region');
  const linked = p.wikipedia?.includes('/wiki/') ? decodeURIComponent(p.wikipedia.split('/wiki/')[1]).replace(/_/g, ' ') : '';
  const unit = {
    iso,
    name,
    local: (cid === 'CHN' ? locals.at(-1) : locals[0]) ?? (lang ? p[`name_${lang}`] ?? '' : ''),
    type,
    capital: (cid === 'USA' ? T.US_CAPITALS[iso] : cid === 'CHN' ? T.CHINA_CAPITALS[iso] : '') ?? '',
    qid: p.wikidataid ?? '',
    wiki: T.REGION_WIKI[iso] ?? (linked || title),
  };
  // Natural Earth drops the "Oblast"/"Krai" that tells a Russian region apart from its city.
  const suffix = cid === 'RUS' && { Region: 'Oblast', Territory: 'Krai' }[type];
  if (suffix) {
    unit.type = suffix;
    if (!/ (Oblast|Krai)$/.test(unit.name)) unit.name = unit.wiki = `${unit.name} ${suffix}`;
  }
  return Object.assign(unit, T.REGION_FIX[p.iso_3166_2]);
}

/** Turn a country's raw units into region features at the level people expect. */
function regionsOf(cid, units) {
  let field = T.GROUP_BY[cid];
  if (field && !units.every((u) => u.properties[field])) field = undefined;
  let regions;
  if (field) {
    const groups = new Map();
    for (const u of units) {
      const key = u.properties[field].trim();
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(u);
    }
    regions = [...groups].map(([key, members]) => {
      const known = T.GROUPS[cid]?.[key];
      const code = (members[0].properties.region_cod ?? '').trim();
      const short = key.replace(/\s*\(.*?\)\s*/g, ' ').trim();
      const [iso, name, local, capital, qid, wiki] = known ?? [
        /^[A-Z]{2}-[A-Z0-9]{1,3}$/.test(code) ? code : '', cid === 'PHL' ? key.replace(/\s*\((Region [^)]*)\)/, '') : short, '', '', '', short,
      ];
      return {
        props: { iso, name, local, type: T.GROUP_TYPE[cid], capital, qid, wiki },
        geometry: members.length === 1 ? members[0].geometry : dissolve(members),
      };
    });
  } else {
    regions = units.map((u) => ({ props: unitProps(cid, u.properties), geometry: u.geometry }));
  }
  regions.sort((a, b) => a.props.name.localeCompare(b.props.name, 'en'));
  // Where units share an ISO code (an outlying island, say), the biggest one gets it.
  const taken = new Set();
  const area = (r) => polygonsOf(r.geometry).reduce((t, p) => t + polygonKm2(p), 0);
  for (const region of [...regions].sort((a, b) => area(b) - area(a))) {
    const { iso, name } = region.props;
    let id = iso && !taken.has(iso) ? iso : `${cid}-${slug(name)}`;
    for (let n = 2; taken.has(id); n++) id = `${cid}-${slug(name)}-${n}`;
    taken.add(id);
    region.id = id;
  }
  return regions.map(({ id, props: { iso, ...rest }, geometry }) => ({ type: 'Feature', properties: { id, ...rest }, geometry }));
}

/** Build one regions topology; capitals the tables do not give come from populated places. */
function regionTopology(features, places, { maxBytes, minKm2 = 40, quantum = 1e6, deriveCapitals = false }) {
  const ready = features.map((f) => ({ ...f, geometry: dropSpecks(f.geometry, { minKm2, keep: 6 }) }));
  const box = ringBox(ready.flatMap((f) => polygonsOf(f.geometry).flatMap((p) => p[0])));
  const extent = Math.min(60, Math.max(box[2] - box[0], box[3] - box[1]));
  const topo = buildTopology(ready, 'regions', { maxBytes, threshold: (extent / 2500) ** 2, quantum });
  addLabels(topo, 'regions');
  if (deriveCapitals) {
    const decoded = feature(topo, topo.objects.regions).features;
    const locate = locator(decoded);
    const best = new Map();
    for (const x of places) {
      if (!/^Admin-[01] (region )?capital/.test(x.p.featurecla)) continue;
      const hit = locate(x.p.longitude, x.p.latitude);
      if (!hit) continue;
      const id = hit.properties.id;
      const rank = (x.p.featurecla.startsWith('Admin-1') ? 1e9 : 0) + x.p.pop_max;
      if (rank > (best.get(id)?.rank ?? -1)) best.set(id, { rank, name: x.p.name });
    }
    for (const g of topo.objects.regions.geometries) if (!g.properties.capital) g.properties.capital = best.get(g.properties.id)?.name ?? '';
  }
  return topo;
}

/* ================================================================ places */

function zoneOfPlace(country, x) {
  if (x.zoneOverride) return x.zoneOverride;
  const zones = country.timezones;
  if (zones.length <= 1) return zones[0] ?? '';
  const { longitude: lon, latitude: lat, adm1name } = x.p;
  const state = T.ZONE_BY_ADM1[country.id]?.[adm1name];
  if (state) {
    if (country.id === 'USA' && adm1name === 'Tennessee' && lon > -85.5) return 'America/New_York';
    if (country.id === 'USA' && adm1name === 'Texas' && lon < -105) return 'America/Denver';
    if (country.id === 'CAN' && adm1name === 'Ontario' && lon < -90) return 'America/Winnipeg';
    return state;
  }
  if (country.id === 'USA' && adm1name === 'Florida' && lon < -85) return 'America/Chicago';
  let best = zones[0], d = Infinity;
  for (const [zone, ax, ay] of T.ZONE_ANCHORS[country.id] ?? []) {
    let dx = Math.abs(ax - lon);
    if (dx > 180) dx = 360 - dx;
    const v = Math.hypot(dx * Math.cos(lat * RAD), ay - lat);
    if (v < d) [best, d] = [zone, v];
  }
  return best;
}

function buildPlaces(places, countries, regionLocators, limit) {
  const byCountry = new Map(countries.map((c) => [c.id, c]));
  const all = places
    .filter((x) => x.c && byCountry.has(x.c))
    .map((x) => {
      const p = x.p;
      const region = regionLocators.get(x.c)?.(p.longitude, p.latitude);
      return {
        n: p.name,
        c: x.c,
        r: region?.properties.name ?? p.adm1name ?? '',
        lat: +p.latitude.toFixed(4),
        lon: +p.longitude.toFixed(4),
        pop: Math.max(0, Math.round(p.pop_max)),
        cap: p.adm0cap === 1 && x.adm === x.c ? 1 : 0,
        tz: zoneOfPlace(byCountry.get(x.c), x),
      };
    })
    .sort((a, b) => b.pop - a.pop || a.n.localeCompare(b.n, 'en') || a.lat - b.lat);

  // Always: capitals and each country's three biggest towns. Then fill by population up to the size limit.
  const chosen = new Set();
  const seen = new Map();
  let bytes = 2;
  const take = (x) => {
    chosen.add(x);
    bytes += Buffer.byteLength(JSON.stringify(x)) + 1;
  };
  for (const x of all) {
    const count = seen.get(x.c) ?? 0;
    seen.set(x.c, count + 1);
    if (x.cap || count < 3) take(x);
  }
  for (const x of all) {
    if (bytes >= limit) break;
    if (!chosen.has(x)) take(x);
  }
  return all.filter((x) => chosen.has(x));
}

/* ================================================================ main */

async function main() {
  await fetchMissing();
  const [a0, a1, pp, mledoze, shp, dbf] = await Promise.all([
    readRaw('ne_10m_admin_0_countries_ind.geojson'),
    readRaw('ne_10m_admin_1_states_provinces.geojson'),
    readRaw('ne_10m_populated_places_simple.geojson'),
    readRaw('countries.json'),
    readFile(join(STATES_DIR, 'Admin2.shp')),
    readFile(join(STATES_DIR, 'Admin2.dbf')),
  ]);
  const indiaStates = readShapefile(shp, dbf);
  log('read', a0.features.length, 'countries,', a1.features.length, 'admin-1 units,', pp.features.length, 'places,', indiaStates.length, 'Indian states and territories');

  // Which drawn country each populated place belongs to.
  const worldFeatures = buildWorld(a0);
  const locate = locator(a0.features);
  const neToId = new Map(a0.features.map((f) => [f.properties.ADM0_A3, countryIdOf(f.properties)]));
  const drawn = new Set(worldFeatures.map((f) => f.properties.id));
  const places = pp.features.map((f) => {
    const p = f.properties;
    const adm = neToId.get(p.adm0_a3) ?? (drawn.has(p.adm0_a3) ? p.adm0_a3 : undefined);
    const hit = locate(p.longitude, p.latitude);
    const at = hit && countryIdOf(hit.properties);
    const c = !adm || (at === 'IND' && (adm === 'PAK' || adm === 'CHN')) ? at : adm;
    // Clocks on the ground, not the claim.
    const zoneOverride = c === 'IND' && adm === 'PAK' ? 'Asia/Karachi' : undefined;
    return { p, adm, c, zoneOverride };
  });

  /* countries + world */
  const facts = new Map(mledoze.map((m) => [m.cca3, m]));
  const countries = worldFeatures.map((f) => buildCountry(f, facts.get(f.properties.id), places));
  const nameOf = new Map(countries.map((c) => [c.id, c.name]));
  for (const f of worldFeatures) f.properties.name = nameOf.get(f.properties.id);

  const worldTopo = buildTopology(worldFeatures.map(({ ne, ...f }) => f), 'countries', {
    maxBytes: 1_150_000,
    threshold: 0.0008,
    detail: (p) => (p.id === 'IND' ? 0.15 : 1),
  });
  addLabels(worldTopo, 'countries');
  fixBorders(countries, worldTopo);

  /* India */
  await rm(join(DATA, 'admin1'), { recursive: true, force: true });
  const outlines = indiaGeometry(indiaStates, a0);
  const states = Object.entries(T.INDIA)
    .map(([state, [id, type, local, capital, qid, wiki]]) => ({
      type: 'Feature',
      properties: { id, name: state, local, type, capital, qid, wiki },
      geometry: outlines.get(state).geometry,
    }))
    .sort((a, b) => a.properties.name.localeCompare(b.properties.name, 'en'));

  const regionTopos = new Map();
  regionTopos.set('IND', regionTopology(states, places, { maxBytes: 450_000, minKm2: 5 }));

  /* other countries' admin-1 */
  const units = assignUnits(a1, a0, countries);
  for (const cid of [...units.keys()].sort()) {
    const features = regionsOf(cid, units.get(cid));
    if (features.length < 2) continue;
    const large = features.length > 45 || (countries.find((c) => c.id === cid).area ?? 0) > 2_000_000;
    regionTopos.set(cid, regionTopology(features, places, {
      maxBytes: large ? 420_000 : 220_000,
      deriveCapitals: !T.GROUP_BY[cid],
    }));
  }

  const index = [];
  const regionLocators = new Map();
  for (const cid of [...regionTopos.keys()].sort()) {
    const topo = regionTopos.get(cid);
    await write(join(DATA, 'admin1', `${cid}.topo.json`), topo);
    const decoded = feature(topo, topo.objects.regions).features;
    regionLocators.set(cid, locator(decoded));
    for (const { properties: p } of decoded) index.push({ c: cid, id: p.id, n: p.name, lat: p.lat, lon: p.lon });
  }
  for (const c of countries) c.hasAdmin1 = regionTopos.has(c.id);

  const placeList = buildPlaces(places, countries, regionLocators, 485_000);

  const sizes = {
    'world.topo.json': await write(join(DATA, 'world.topo.json'), worldTopo),
    'countries.json': await write(join(DATA, 'countries.json'), countries.sort(byId)),
    'places.json': await write(join(DATA, 'places.json'), placeList),
    'regions-index.json': await write(join(DATA, 'regions-index.json'), index),
  };
  for (const [name, bytes] of Object.entries(sizes)) log(name.padEnd(20), (bytes / 1024).toFixed(0), 'KB');
  log('countries', countries.length, '| admin-1 files', regionTopos.size, '| regions', index.length, '| places', placeList.length);
}

main().catch((error) => {
  console.error('[data] FAILED:', error.stack ?? error.message);
  process.exit(1);
});
