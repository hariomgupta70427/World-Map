import { describe, expect, it } from 'vitest';
import { boundsOf, rasterize, simplify, shapeAt, WORLD_BOX, type Shape } from './geo';
import { normalAt, project, subsolarPoint, wrapLon, type ViewState } from './math';

const view = (over: Partial<ViewState> = {}): ViewState => ({ lon: 0, lat: 0, alt: 2, pitch: 0, morph: 0, ...over });

const square = (index: number, w: number, s: number, e: number, n: number): Shape<{ lon: number; lat: number }> => ({
  index,
  props: { lon: (w + e) / 2, lat: (s + n) / 2 },
  polys: [[[[w, s], [e, s], [e, n], [w, n], [w, s]]]],
  boxes: [[w, s, e, n]],
});

describe('projection', () => {
  it('puts the looked-at point straight ahead on the globe and on the flat map', () => {
    for (const morph of [0, 0.5, 1]) {
      const p = project(77, 28, 0, view({ lon: 77, lat: 28, morph }), [0, 0, 0]);
      expect(p[0]).toBeCloseTo(0, 6);
      expect(p[1]).toBeCloseTo(0, 6);
      expect(p[2]).toBeCloseTo(1, 6);
    }
  });

  it('wraps a unit sphere when not unrolled', () => {
    const p = project(130, -40, 0, view({ lon: 20, lat: 10 }), [0, 0, 0]);
    expect(Math.hypot(...p)).toBeCloseTo(1, 6);
  });

  it('is an equirectangular plane when fully unrolled', () => {
    const p = project(90, 45, 0, view({ morph: 1 }), [0, 0, 0]);
    expect(p[0]).toBeCloseTo(Math.PI / 2, 2);
    expect(p[1]).toBeCloseTo(Math.PI / 4, 2);
    expect(p[2]).toBeCloseTo(1, 2);
  });

  it('faces the camera at the centre', () => {
    const n = normalAt(10, 50, view({ lon: 10, lat: 50 }), [0, 0, 0]);
    expect(n[2]).toBeCloseTo(1, 6);
  });
});

describe('sun', () => {
  it('stands near the tropic of Capricorn at the December solstice', () => {
    expect(subsolarPoint(new Date('2026-12-21T12:00:00Z')).lat).toBeCloseTo(-23.44, 1);
  });

  it('is overhead close to Greenwich at noon UTC', () => {
    expect(Math.abs(subsolarPoint(new Date('2026-06-15T12:00:00Z')).lon)).toBeLessThan(2);
  });
});

describe('geography', () => {
  const shapes = [square(1, 0, 0, 10, 10), square(300, 20, 0, 30, 10)];

  it('finds the shape under a point', () => {
    expect(shapeAt(shapes, 5, 5)?.index).toBe(1);
    expect(shapeAt(shapes, 25, 5)?.index).toBe(300);
    expect(shapeAt(shapes, 15, 5)).toBeNull();
  });

  it('paints ids into two bytes with hard edges', () => {
    const data = rasterize(shapes, 360, 180, WORLD_BOX);
    const at = (lon: number, lat: number) => {
      const o = ((lat + 90) * 360 + (lon + 180)) * 2;
      return data[o] + data[o + 1] * 256;
    };
    expect(at(5, 5)).toBe(1);
    expect(at(25, 5)).toBe(300);
    expect(at(15, 5)).toBe(0);
  });

  it('frames shapes on both sides of the antimeridian without circling the world', () => {
    const [west, , width] = boundsOf([square(1, 170, -20, 180, -10), square(2, -180, -20, -175, -10)]);
    expect(west).toBe(170);
    expect(width).toBeCloseTo(15, 6);
  });

  it('wraps longitudes', () => {
    expect(wrapLon(190)).toBe(-170);
  });

  it('drops points that sit on the line and keeps real corners', () => {
    const line = [[0, 0], [1, 0.001], [2, 0], [3, 2], [4, 0]];
    expect(simplify(line, 0.1)).toEqual([[0, 0], [2, 0], [3, 2], [4, 0]]);
  });
});
