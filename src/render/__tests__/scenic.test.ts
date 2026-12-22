import { describe, expect, it } from 'vitest';
import { generateDynamicMap } from '../../engine/mapGen';
import type { BiomeId } from '../../engine/types';
import {
  buildCampDressingProps,
  buildCampPerimeterPalisade,
  drawCampDressingProp25D,
  drawScenicProp25D,
  generateScenicProps
} from '../scenic';

describe('Scenic flora and camp perimeter walls', () => {
  it('generates deterministic, biome-appropriate scenic props excluding camp core and ponds', () => {
    const biomes: BiomeId[] = ['woodland', 'fen', 'ashen', 'highlands', 'ruins'];
    for (const biome of biomes) {
      const map = generateDynamicMap(2026, 1, undefined, [biome]);
      const p1 = generateScenicProps(map, 230);
      const p2 = generateScenicProps(map, 230);
      expect(p1).toEqual(p2);
      expect(p1.length).toBeGreaterThanOrEqual(100);

      for (const prop of p1) {
        expect(Math.hypot(prop.x, prop.y)).toBeGreaterThanOrEqual(254);
        for (const obs of map.obstacles) {
          if (obs.kind !== 'pond') continue;
          expect(Math.hypot(prop.x - obs.x, prop.y - obs.y)).toBeGreaterThanOrEqual(obs.radius + 14);
        }
      }
    }
  });

  it('builds a curved camp perimeter palisade with clean open road gateways at Lv >= 1', () => {
    const map = generateDynamicMap(777, 1, undefined, ['woodland']);
    expect(buildCampPerimeterPalisade(map.roads, 0)).toEqual([]);

    const walls = buildCampPerimeterPalisade(map.roads, 2);
    expect(walls.length).toBeGreaterThan(10);
    expect(walls.some((w) => w.hasTorch)).toBe(true);

    const roadAngles = map.roads.map((r) => Math.atan2(r[0].y, r[0].x));
    for (const w of walls) {
      for (const ra of roadAngles) {
        let diff = (w.angle - ra) % (Math.PI * 2);
        if (diff > Math.PI) diff -= Math.PI * 2;
        if (diff < -Math.PI) diff += Math.PI * 2;
        expect(Math.abs(diff)).toBeGreaterThanOrEqual(0.24 - 1e-6);
      }
    }
  });

  it('safely no-ops drawScenicProp25D in headless Node', () => {
    expect(() =>
      drawScenicProp25D(
        {} as CanvasRenderingContext2D,
        0,
        0,
        { id: 0, kind: 'fern', x: 300, y: 300, scale: 1, flip: false, variant: 0, swayPhase: 0 },
        1,
        0,
        'woodland',
        false
      )
    ).not.toThrow();
  });

  it('builds deterministic camp dressing props clear of roads and no-ops safely in headless Node', () => {
    const map = generateDynamicMap(999, 1, undefined, ['woodland']);
    const p1 = buildCampDressingProps(map.roads);
    const p2 = buildCampDressingProps(map.roads);
    expect(p1).toEqual(p2);
    expect(p1.length).toBeGreaterThanOrEqual(2);
    expect(() =>
      drawCampDressingProp25D({} as CanvasRenderingContext2D, 0, 0, p1[0], 1)
    ).not.toThrow();
  });
});
