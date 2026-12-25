import { describe, expect, it } from 'vitest';
import { Governor } from './quality';

const feed = (g: Governor, ms: number, frames: number) => {
  let changes = 0;
  for (let i = 0; i < frames; i++) if (g.sample(ms)) changes++;
  return changes;
};

describe('Governor', () => {
  it('keeps full resolution when frames arrive on time', () => {
    const g = new Governor();
    expect(feed(g, 16.7, 600)).toBe(0);
    expect(g.scale).toBe(1);
  });

  it('steps down while drawing is slow, then stops at the floor', () => {
    const g = new Governor();
    feed(g, 40, 600);
    expect(g.scale).toBe(0.5);
    expect(g.struggling).toBe(true);
  });

  it('does not mistake a 30 frames a second display for a slow graphics card', () => {
    const g = new Governor();
    for (let i = 0; i < 100; i++) g.idle(33.3);
    feed(g, 33.3, 600);
    expect(g.scale).toBe(1);
  });

  it('shrugs off a few hitches among good frames', () => {
    const g = new Governor();
    for (let i = 0; i < 200; i++) g.sample(i % 12 === 0 ? 190 : 16.7);
    expect(g.scale).toBe(1);
  });

  it('keeps trying full resolution after a step up that held', () => {
    const g = new Governor();
    feed(g, 30, 24); // down
    feed(g, 16, 240); // up
    feed(g, 16, 240); // and it holds
    feed(g, 30, 24); // much later, a bad patch: down
    feed(g, 16, 240);
    expect(g.scale).toBe(1);
  });

  it('does not keep bouncing back to a level that proved too slow', () => {
    const g = new Governor();
    feed(g, 30, 24); // too slow: down
    feed(g, 16, 240); // fine: try going up
    feed(g, 30, 24); // too slow again: down
    expect(feed(g, 16, 2000)).toBe(0);
    expect(g.scale).toBe(0.85);
  });
});
