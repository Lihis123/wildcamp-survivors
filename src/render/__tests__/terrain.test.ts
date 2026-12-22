import { describe, expect, it } from 'vitest';
import { generateDynamicMap } from '../../engine/mapGen';
import type { BiomeId } from '../../engine/types';
import {
  TerrainRenderer,
  buildBorderCanopyMounds,
  generateBiomeDecals,
  sampleWorldBorderRadius,
  smoothPolyline
} from '../terrain';

describe('Terrain rendering helpers', () => {
  it('computes a periodic, deterministic organic world border radius within ±20 units', () => {
    const base = 1220;
    const r0 = sampleWorldBorderRadius(0, base, 42);
    const r2pi = sampleWorldBorderRadius(Math.PI * 2, base, 42);
    expect(r0).toBeCloseTo(r2pi, 6);
    expect(sampleWorldBorderRadius(1.23, base, 42)).toBe(sampleWorldBorderRadius(1.23, base, 42));
    expect(sampleWorldBorderRadius(1.23, base, 42)).not.toBe(sampleWorldBorderRadius(1.23, base, 99));

    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const r = sampleWorldBorderRadius(a, base, 1337);
      expect(r).toBeGreaterThanOrEqual(base - 20);
      expect(r).toBeLessThanOrEqual(base + 20);
    }
  });

  it('smooths polylines with Catmull-Rom while preserving endpoints', () => {
    const short = [
      { x: 10, y: 20 },
      { x: 30, y: 40 }
    ];
    expect(smoothPolyline(short, 6)).toEqual(short);

    const path = [
      { x: 0, y: 0 },
      { x: 100, y: 60 },
      { x: 200, y: -20 },
      { x: 300, y: 40 }
    ];
    const smooth = smoothPolyline(path, 5);
    expect(smooth.length).toBeGreaterThan(path.length);
    expect(smooth[0]).toEqual(path[0]);
    expect(smooth[smooth.length - 1]).toEqual(path[path.length - 1]);
  });

  it('generates deterministic biome decals avoiding the campfire core and pond interiors', () => {
    const biomes: BiomeId[] = ['woodland', 'ashen', 'fen', 'highlands', 'ruins'];
    const validKinds = new Set(['tuft', 'flower', 'pebble', 'crack', 'moss', 'ember', 'reed', 'slab']);

    for (const biome of biomes) {
      const map = generateDynamicMap(12345, 1, undefined, [biome]);
      const d1 = generateBiomeDecals(map, 210);
      const d2 = generateBiomeDecals(map, 210);
      expect(d1).toEqual(d2);
      expect(d1.length).toBeGreaterThan(100);

      for (const d of d1) {
        expect(validKinds.has(d.kind)).toBe(true);
        expect(Math.hypot(d.x, d.y)).toBeGreaterThanOrEqual(68);
        for (const obs of map.obstacles) {
          if (obs.kind !== 'pond') continue;
          expect(Math.hypot(d.x - obs.x, d.y - obs.y)).toBeGreaterThanOrEqual(obs.radius + 14);
        }
      }
    }
  });

  it('builds full-perimeter border canopy mounds with positive radii', () => {
    const mounds = buildBorderCanopyMounds(1220, 77);
    expect(mounds.length).toBe(96);
    for (const m of mounds) {
      expect(m.rx).toBeGreaterThan(0);
      expect(m.ry).toBeGreaterThan(0);
      expect(Math.hypot(m.x, m.y)).toBeGreaterThan(1200);
    }
  });

  it('instantiates TerrainRenderer safely in headless Node', () => {
    expect(() => new TerrainRenderer()).not.toThrow();
  });
});
