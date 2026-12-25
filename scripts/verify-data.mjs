#!/usr/bin/env node
/** Checks public/data against the contract in src/lib/types.ts. Exits non-zero on failure. */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { feature } from 'topojson-client';
import { RAD, polygonsOf, inRings, locator, ringArea } from './geometry.mjs';

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data');
const load = (p) => JSON.parse(readFileSync(join(DATA, p), 'utf8'));
const decode = (topo, name) => feature(topo, topo.objects[name]).features;
const failures = [];
const check = (ok, message) => ok || failures.push(message);

const world = decode(load('world.topo.json'), 'countries');
const countries = load('countries.json');
const places = load('places.json');
const index = load('regions-index.json');
const ids = new Set(countries.map((c) => c.id));

function geometryChecks(features, file) {
  const seen = new Set();
  for (const f of features) {
    const p = f.properties;
    check(p.id && !seen.has(p.id), `${file}: duplicate id ${p.id}`);
    seen.add(p.id);
    const polys = polygonsOf(f.geometry);
    check(polys.length, `${file}: ${p.id} has no polygon`);
    for (const poly of polys) {
      for (const ring of poly) {
        check(ring.length >= 4 && Math.abs(ringArea(ring)) > 0, `${file}: ${p.id} degenerate ring`);
        for (let i = 1; i < ring.length; i++) {
          const [ax, ay] = ring[i - 1], [bx, by] = ring[i];
          const poleEdge = ay < -89.9 && by < -89.9;
          check(Math.abs(bx - ax) < 180 || poleEdge, `${file}: ${p.id} crosses the antimeridian (${ax},${ay} -> ${bx},${by})`);
          check(Math.abs(bx) <= 180.001 && Math.abs(by) <= 90.001, `${file}: ${p.id} out of range`);
        }
      }
    }
    check(polys.some((poly) => inRings(poly, p.lon, p.lat)), `${file}: ${p.id} label point outside (${p.lon},${p.lat})`);
  }
}

/* countries */
geometryChecks(world, 'world');
const drawn = new Set(world.map((f) => f.properties.id));
check(drawn.size === ids.size && [...ids].every((id) => drawn.has(id)), 'countries.json and world.topo.json ids differ');
const zones = new Set();
for (const c of countries) {
  for (const n of c.borders) check(ids.has(n) && countries.find((o) => o.id === n).borders.includes(c.id), `${c.id}: bad neighbour ${n}`);
  check(/^Q\d+$/.test(c.qid) && c.wiki, `${c.id}: qid/wiki missing`);
  check(c.bbox[0] < c.bbox[2] && c.bbox[1] < c.bbox[3], `${c.id}: bbox ${c.bbox}`);
  check(c.hasAdmin1 === existsSync(join(DATA, 'admin1', `${c.id}.topo.json`)), `${c.id}: hasAdmin1 wrong`);
  c.timezones.forEach((z) => zones.add(z));
}
for (const p of places) {
  check(ids.has(p.c), `place ${p.n}: unknown country ${p.c}`);
  if (p.tz) zones.add(p.tz);
}
for (const z of zones) {
  try { new Intl.DateTimeFormat('en', { timeZone: z }); } catch { failures.push(`invalid time zone ${z}`); }
}

/* admin */
let regions = 0;
const regionIds = new Set();
for (const level of ['admin1']) {
  for (const name of readdirSync(join(DATA, level))) {
    const features = decode(load(`${level}/${name}`), 'regions');
    geometryChecks(features, `${level}/${name}`);
    if (level === 'admin1') {
      const cid = name.split('.')[0];
      check(ids.has(cid), `${name}: unknown country`);
      regions += features.length;
      features.forEach((f) => regionIds.add(`${cid}/${f.properties.id}`));
    }
  }
}
check(regions === index.length && index.every((r) => regionIds.has(`${r.c}/${r.id}`)), 'regions-index does not match admin1');

/* India */
const india = decode(load('admin1/IND.topo.json'), 'regions');
check(india.length === 36, `IND has ${india.length} units`);
check(india.filter((f) => f.properties.type === 'State').length === 28, 'IND does not have 28 states');

/* India's official extent: these must be India in every layer, and in no neighbour's states. */
const claim = {
  Gilgit: [74.31, 35.92], Skardu: [75.63, 35.3], 'Aksai Chin': [79.2, 35.2], Shaksgam: [76.7, 36.0],
  Muzaffarabad: [73.47, 34.37], Tawang: [91.87, 27.58], Siachen: [77.1, 35.4], Kalapani: [80.9, 30.2],
};
const inWorld = locator(world);
const inStates = locator(india);
const others = ['CHN', 'PAK', 'NPL'].map((cid) => [cid, locator(decode(load(`admin1/${cid}.topo.json`), 'regions'))]);
for (const [name, [x, y]] of Object.entries(claim)) {
  check(inWorld(x, y)?.properties.id === 'IND', `world: ${name} is not India`);
  check(['IN-LA', 'IN-JK', 'IN-AR', 'IN-UK'].includes(inStates(x, y)?.properties.id), `admin1/IND: ${name} missing`);
  for (const [cid, find] of others) check(!find(x, y), `admin1/${cid} covers ${name}`);
}

/* distance between the two drawings of India's land border */
const worldIndia = world.find((f) => f.properties.id === 'IND');
const segments = (features) => features.flatMap((f) => polygonsOf(f.geometry).flatMap((p) => p.flatMap((r) => r.slice(1).map((b, i) => [r[i], b]))));
const stateSegs = segments(india);
const key = (c) => `${c[0].toFixed(3)},${c[1].toFixed(3)}`;
const neighbourPoints = new Set(world.filter((f) => f !== worldIndia).flatMap((f) => polygonsOf(f.geometry).flatMap((p) => p.flat().map(key))));
const distances = [];
for (const [a, b] of segments([worldIndia])) {
  if (!neighbourPoints.has(key(a)) || !neighbourPoints.has(key(b))) continue;
  for (let s = 0; s < 4; s++) {
    const x = a[0] + ((b[0] - a[0]) * s) / 4, y = a[1] + ((b[1] - a[1]) * s) / 4;
    const k = Math.cos(y * RAD);
    let best = Infinity;
    for (const [c, d] of stateSegs) {
      if (Math.abs(c[0] - x) > 1.5 || Math.abs(c[1] - y) > 1.5) continue;
      const dx = (d[0] - c[0]) * k, dy = d[1] - c[1];
      const t = Math.max(0, Math.min(1, ((x - c[0]) * k * dx + (y - c[1]) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot((c[0] - x) * k + t * dx, c[1] - y + t * dy) * 111);
    }
    distances.push(best);
  }
}
distances.sort((a, b) => a - b);
const q = (f) => distances[Math.floor((distances.length - 1) * f)].toFixed(1);
console.log(`India land border, world vs states (km): median ${q(0.5)}, p90 ${q(0.9)}, p99 ${q(0.99)}, max ${q(1)}`);

/* report */
const size = (p) => statSync(join(DATA, p)).size;
for (const f of ['world.topo.json', 'countries.json', 'places.json', 'regions-index.json']) console.log(f.padEnd(20), (size(f) / 1024).toFixed(0), 'KB');
for (const level of ['admin1']) {
  const all = readdirSync(join(DATA, level)).map((n) => [n, size(`${level}/${n}`)]).sort((a, b) => b[1] - a[1]);
  console.log(level, all.length, 'files,', (all.reduce((t, [, s]) => t + s, 0) / 1024).toFixed(0), 'KB; largest', all.slice(0, 4).map(([n, s]) => `${n.split('.')[0]} ${(s / 1024).toFixed(0)}KB`).join(', '));
}
const empty = (k) => countries.filter((c) => (Array.isArray(c[k]) ? !c[k].length : c[k] === '' || c[k] === null)).map((c) => c.id);
for (const k of ['iso2', 'capital', 'capitalLatLng', 'population', 'area', 'flag', 'timezones']) console.log(`countries without ${k}:`, empty(k).join(' ') || '-');
const all = readdirSync(join(DATA, 'admin1')).flatMap((n) => decode(load(`admin1/${n}`), 'regions').map((f) => f.properties));
for (const k of ['local', 'capital', 'qid']) console.log(`regions without ${k}: ${all.filter((r) => !r[k]).length}/${all.length}`);
console.log(`countries ${countries.length}, regions ${regions}, places ${places.length} (capitals ${places.filter((p) => p.cap).length})`);

if (failures.length) {
  console.error(`FAILED ${failures.length}`);
  console.error([...new Set(failures)].slice(0, 60).join('\n'));
  process.exit(1);
}
console.log('ALL CHECKS PASSED');
