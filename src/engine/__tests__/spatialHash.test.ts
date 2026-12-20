import { describe, expect, it } from 'vitest';
import { mulberry32, randRange } from '../rng';
import { SpatialHash } from '../spatialHash';

interface TestEntity {
  id: number;
  x: number;
  y: number;
  radius: number;
}

describe('SpatialHash', () => {
  it('matches brute-force radius queries across 200 random entities including large bosses', () => {
    const rng = mulberry32(42);
    const entities: TestEntity[] = [];
    for (let i = 0; i < 195; i++) {
      entities.push({
        id: i,
        x: randRange(rng, -1200, 1200),
        y: randRange(rng, -1200, 1200),
        radius: randRange(rng, 8, 22)
      });
    }
    // Large entities spanning cell boundaries
    for (let i = 195; i < 200; i++) {
      entities.push({
        id: i,
        x: randRange(rng, -400, 400),
        y: randRange(rng, -400, 400),
        radius: 95
      });
    }

    const grid = new SpatialHash<TestEntity>(120);
    grid.rebuild(entities);

    for (let q = 0; q < 25; q++) {
      const qx = randRange(rng, -1000, 1000);
      const qy = randRange(rng, -1000, 1000);
      const qr = randRange(rng, 20, 320);

      const expected = entities
        .filter((e) => Math.hypot(e.x - qx, e.y - qy) <= qr + e.radius)
        .map((e) => e.id)
        .sort((a, b) => a - b);

      const actual = grid
        .queryRadius(qx, qy, qr)
        .map((e) => e.id)
        .sort((a, b) => a - b);

      expect(actual).toEqual(expected);
    }
  });

  it('finds the nearest matching entity within maxRadius', () => {
    const grid = new SpatialHash<TestEntity>(100);
    const a: TestEntity = { id: 1, x: 10, y: 0, radius: 10 };
    const b: TestEntity = { id: 2, x: 50, y: 0, radius: 10 };
    const c: TestEntity = { id: 3, x: 400, y: 0, radius: 10 };
    grid.rebuild([a, b, c]);

    expect(grid.queryNearest(0, 0, 120)?.id).toBe(1);
    expect(grid.queryNearest(0, 0, 120, (e) => e.id !== 1)?.id).toBe(2);
    expect(grid.queryNearest(0, 0, 120, (e) => e.id === 3)).toBeNull();
  });
});
