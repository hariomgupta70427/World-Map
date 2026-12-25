/** Just enough of the ESRI shapefile format to read a polygon layer and its attribute table. */

const signedArea = (ring) => ring.reduce((sum, [x, y], i) => {
  const [nx, ny] = ring[(i + 1) % ring.length];
  return sum + x * ny - nx * y;
}, 0) / 2;

function contains(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** The format marks outer rings clockwise and holes counter-clockwise. GeoJSON wants the reverse. */
function toPolygons(rings) {
  const outers = [];
  const holes = [];
  for (const ring of rings) (signedArea(ring) < 0 ? outers : holes).push(ring.reverse());
  const polygons = outers.map((outer) => [outer]);
  for (const hole of holes) {
    const host = polygons.find(([outer]) => contains(outer, hole[0]));
    if (host) host.push(hole);
  }
  return polygons;
}

function readGeometries(shp) {
  const out = [];
  for (let at = 100; at < shp.length;) {
    const bytes = shp.readInt32BE(at + 4) * 2;
    const start = at + 8;
    at = start + bytes;
    const type = shp.readInt32LE(start);
    if (type !== 5 && type !== 15 && type !== 25) throw new Error(`shapefile: unsupported shape type ${type}`);
    const parts = shp.readInt32LE(start + 36);
    const points = shp.readInt32LE(start + 40);
    const firsts = Array.from({ length: parts }, (_, i) => shp.readInt32LE(start + 44 + i * 4));
    const base = start + 44 + parts * 4;
    const rings = firsts.map((first, i) => {
      const end = firsts[i + 1] ?? points;
      return Array.from({ length: end - first }, (_, k) => {
        const o = base + (first + k) * 16;
        return [shp.readDoubleLE(o), shp.readDoubleLE(o + 8)];
      });
    });
    out.push({ type: 'MultiPolygon', coordinates: toPolygons(rings) });
  }
  return out;
}

function readTable(dbf) {
  const count = dbf.readUInt32LE(4);
  const header = dbf.readUInt16LE(8);
  const length = dbf.readUInt16LE(10);
  const fields = [];
  for (let at = 32; dbf[at] !== 0x0d; at += 32) {
    fields.push({ name: dbf.toString('latin1', at, at + 11).replace(/\0.*$/s, ''), size: dbf[at + 16] });
  }
  return Array.from({ length: count }, (_, i) => {
    let at = header + i * length + 1; // the first byte of a record is its deletion flag
    return Object.fromEntries(fields.map(({ name, size }) => {
      const value = dbf.toString('utf8', at, at + size).replace(/\0.*$/s, '').trim();
      at += size;
      return [name, value];
    }));
  });
}

export function readShapefile(shp, dbf) {
  const geometries = readGeometries(shp);
  const rows = readTable(dbf);
  if (geometries.length !== rows.length) throw new Error('shapefile: geometry and attribute counts differ');
  return geometries.map((geometry, i) => ({ type: 'Feature', properties: rows[i], geometry }));
}
