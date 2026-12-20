import { describe, expect, it } from 'vitest';
import { CAMP_SAFE_RADIUS } from '../camp';
import { generateDynamicMap, isCellReachable } from '../mapGen';

describe('dynamic map generation', () => {
  it('is deterministic for identical runSeed and day', () => {
    const a = generateDynamicMap(424242, 1);
    const b = generateDynamicMap(424242, 1);
    expect(a.biome).toBe(b.biome);
    expect(a.obstacles).toEqual(b.obstacles);
    expect(a.portals).toEqual(b.portals);
    expect(a.shrines).toEqual(b.shrines);
  });

  it('generates distinct maps and non-repeating biomes across consecutive days', () => {
    let prevBiome = undefined;
    const seenSeeds = new Set<number>();
    for (let day = 1; day <= 6; day++) {
      const map = generateDynamicMap(987654, day, prevBiome);
      if (prevBiome) {
        expect(map.biome).not.toBe(prevBiome);
      }
      expect(seenSeeds.has(map.seed)).toBe(false);
      seenSeeds.add(map.seed);
      prevBiome = map.biome;
    }
  });

  it('never places obstacles inside the persistent Main Camp safe clearing', () => {
    for (let seed = 1; seed <= 10; seed++) {
      const map = generateDynamicMap(seed * 1337, seed % 4 + 1);
      for (const obs of map.obstacles) {
        const dist = Math.hypot(obs.x, obs.y);
        expect(dist).toBeGreaterThanOrEqual(CAMP_SAFE_RADIUS + obs.radius);
      }
    }
  });

  it('guarantees all portals, shrines, and pickups are reachable from camp across 20 seeds', () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (let day = 1; day <= 2; day++) {
        const map = generateDynamicMap(seed * 9973 + 5, day);
        for (const portal of map.portals) {
          expect(isCellReachable(map.navGrid, portal.x, portal.y)).toBe(true);
        }
        for (const shrine of map.shrines) {
          expect(isCellReachable(map.navGrid, shrine.x, shrine.y)).toBe(true);
        }
        for (const pickup of map.pickups) {
          expect(isCellReachable(map.navGrid, pickup.x, pickup.y)).toBe(true);
        }
      }
    }
  });
});
