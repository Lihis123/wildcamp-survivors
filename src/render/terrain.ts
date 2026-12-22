import { hasAnyAffordableCampAction } from '../engine/camp';
import { hashSeed, mulberry32 } from '../engine/rng';
import type { BiomeId, BiomePalette, GameState, MapData, Vec2 } from '../engine/types';
import type { AssetManager } from './assets';
import { worldToScreen, GROUND_TILT, type Camera, type Viewport } from './projection';

/**
 * Matches ground tile pixel density (~1.5 world units per native pixel on a 256px-native
 * tile upscaled 2x to 512x512) to the ~1.25–1.4 world-unit pixel density of unit sprites.
 */
export const TERRAIN_PATTERN_SCALE = 0.75;

const OVERLAY_WIDTH = 1440;
const OVERLAY_HEIGHT = 1040;
const BORDER_SEGMENTS = 72;
const AMBIENT_MOTE_COUNT = 24;

const BAYER_4X4 = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16
];

export type TerrainDecalKind =
  | 'tuft'
  | 'flower'
  | 'pebble'
  | 'crack'
  | 'moss'
  | 'ember'
  | 'reed'
  | 'slab';

export interface TerrainDecal {
  x: number;
  y: number;
  kind: TerrainDecalKind;
  size: number;
  variant: number;
  angle: number;
}

export interface BorderMound {
  angle: number;
  x: number;
  y: number;
  rx: number;
  ry: number;
  shade: number;
  variant: number;
}

type RGB = readonly [number, number, number];

interface BiomeRoadColors {
  lip: RGB;
  edge: RGB;
  bedDark: RGB;
  bedMid: RGB;
  bedLight: RGB;
  center: RGB;
  hearthCore: RGB;
  patchLight: RGB;
  patchDark: RGB;
}

const BIOME_ROAD_COLORS: Record<string, BiomeRoadColors> = {
  woodland: {
    lip: [32, 44, 26],
    edge: [84, 68, 46],
    bedDark: [98, 78, 54],
    bedMid: [116, 94, 66],
    bedLight: [132, 108, 76],
    center: [146, 120, 86],
    hearthCore: [68, 52, 36],
    patchLight: [76, 112, 66],
    patchDark: [36, 58, 38]
  },
  ashen: {
    lip: [30, 24, 22],
    edge: [72, 58, 52],
    bedDark: [84, 68, 60],
    bedMid: [98, 80, 70],
    bedLight: [112, 92, 82],
    center: [126, 106, 94],
    hearthCore: [52, 38, 32],
    patchLight: [86, 72, 66],
    patchDark: [42, 34, 32]
  },
  fen: {
    lip: [20, 32, 26],
    edge: [52, 56, 44],
    bedDark: [60, 62, 48],
    bedMid: [72, 72, 56],
    bedLight: [84, 82, 64],
    center: [96, 92, 72],
    hearthCore: [46, 42, 32],
    patchLight: [56, 84, 66],
    patchDark: [26, 42, 36]
  },
  highlands: {
    lip: [40, 48, 42],
    edge: [98, 90, 74],
    bedDark: [114, 104, 84],
    bedMid: [130, 120, 98],
    bedLight: [146, 136, 112],
    center: [160, 150, 126],
    hearthCore: [82, 72, 58],
    patchLight: [90, 112, 90],
    patchDark: [46, 58, 50]
  },
  ruins: {
    lip: [34, 42, 38],
    edge: [78, 84, 74],
    bedDark: [84, 92, 82],
    bedMid: [98, 106, 96],
    bedLight: [114, 122, 110],
    center: [128, 136, 122],
    hearthCore: [68, 66, 56],
    patchLight: [78, 98, 78],
    patchDark: [42, 52, 46]
  }
};

function fastHash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function smoothNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const v00 = fastHash2D(ix, iy, seed);
  const v10 = fastHash2D(ix + 1, iy, seed);
  const v01 = fastHash2D(ix, iy + 1, seed);
  const v11 = fastHash2D(ix + 1, iy + 1, seed);
  const top = v00 + (v10 - v00) * sx;
  const bot = v01 + (v11 - v01) * sx;
  return top + (bot - top) * sy;
}

function setPixel(
  data: Uint8ClampedArray,
  idx: number,
  rgb: RGB,
  alpha: number
): void {
  data[idx] = rgb[0];
  data[idx + 1] = rgb[1];
  data[idx + 2] = rgb[2];
  data[idx + 3] = alpha;
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) {
    const dx = px - ax;
    const dy = py - ay;
    return dx * dx + dy * dy;
  }
  let t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = px - (ax + t * abx);
  const dy = py - (ay + t * aby);
  return dx * dx + dy * dy;
}

/**
 * Periodic organic border radius using integer harmonics so the perimeter closes
 * smoothly at `angle = 0` and `angle = 2π` within ±20 world units of `worldRadius`.
 */
export function sampleWorldBorderRadius(
  angle: number,
  worldRadius: number,
  seed: number
): number {
  const s = (seed >>> 0) % 10000;
  const p1 = (s * 0.0131) % (Math.PI * 2);
  const p2 = (s * 0.0297 + 1.4) % (Math.PI * 2);
  const p3 = (s * 0.0473 + 2.8) % (Math.PI * 2);
  const p4 = (s * 0.0719 + 4.1) % (Math.PI * 2);
  const wave =
    Math.sin(angle * 3 + p1) * 7.5 +
    Math.sin(angle * 7 + p2) * 5.2 +
    Math.sin(angle * 13 + p3) * 3.6 +
    Math.sin(angle * 19 + p4) * 2.1;
  return worldRadius + Math.max(-20, Math.min(20, wave));
}

/**
 * Catmull-Rom spline smoothing preserving endpoints exactly.
 */
export function smoothPolyline(points: readonly Vec2[], subdivisions = 5): Vec2[] {
  if (points.length < 3 || subdivisions <= 1) {
    return points.map((p) => ({ x: p.x, y: p.y }));
  }
  const out: Vec2[] = [];
  const n = points.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(n - 1, i + 2)];
    for (let s = 0; s < subdivisions; s++) {
      const t = s / subdivisions;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1.x +
          (-p0.x + p2.x) * t +
          (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 +
          (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3);
      const y =
        0.5 *
        (2 * p1.y +
          (-p0.y + p2.y) * t +
          (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 +
          (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3);
      out.push({ x, y });
    }
  }
  const last = points[n - 1];
  out.push({ x: last.x, y: last.y });
  return out;
}

const BIOME_DECAL_WEIGHTS: Record<string, ReadonlyArray<{ kind: TerrainDecalKind; weight: number }>> = {
  woodland: [
    { kind: 'tuft', weight: 46 },
    { kind: 'flower', weight: 16 },
    { kind: 'pebble', weight: 20 },
    { kind: 'moss', weight: 18 }
  ],
  ashen: [
    { kind: 'crack', weight: 36 },
    { kind: 'pebble', weight: 42 },
    { kind: 'ember', weight: 22 }
  ],
  fen: [
    { kind: 'reed', weight: 32 },
    { kind: 'moss', weight: 30 },
    { kind: 'tuft', weight: 24 },
    { kind: 'pebble', weight: 14 }
  ],
  highlands: [
    { kind: 'tuft', weight: 38 },
    { kind: 'pebble', weight: 28 },
    { kind: 'slab', weight: 20 },
    { kind: 'flower', weight: 14 }
  ],
  ruins: [
    { kind: 'slab', weight: 34 },
    { kind: 'moss', weight: 28 },
    { kind: 'crack', weight: 22 },
    { kind: 'pebble', weight: 16 }
  ]
};

function pickDecalKind(rng: () => number, biome: BiomeId): TerrainDecalKind {
  const table = BIOME_DECAL_WEIGHTS[biome] ?? BIOME_DECAL_WEIGHTS.woodland;
  let total = 0;
  for (const row of table) total += row.weight;
  let roll = rng() * total;
  for (const row of table) {
    roll -= row.weight;
    if (roll <= 0) return row.kind;
  }
  return table[0].kind;
}

export function generateBiomeDecals(map: MapData, campSafeRadius: number): TerrainDecal[] {
  const rng = mulberry32(hashSeed(map.seed, 9103));
  const decals: TerrainDecal[] = [];
  const targetCount = 620;
  const maxR = Math.max(120, map.worldRadius - 50);
  const minR = Math.max(68, Math.min(campSafeRadius * 0.42, 82));

  let attempts = 0;
  while (decals.length < targetCount && attempts < targetCount * 4) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const dist = Math.sqrt(rng()) * maxR;
    if (dist < minR) continue;
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist;

    // Exclude pond interiors so ground decals never float on water
    let inPond = false;
    for (const obs of map.obstacles) {
      if (obs.kind !== 'pond') continue;
      if (Math.hypot(x - obs.x, y - obs.y) < obs.radius + 14) {
        inPond = true;
        break;
      }
    }
    if (inPond) continue;

    decals.push({
      x,
      y,
      kind: pickDecalKind(rng, map.biome),
      size: 0.8 + rng() * 0.6,
      variant: Math.floor(rng() * 3),
      angle: rng() * Math.PI * 2
    });
  }
  return decals;
}

export function buildBorderCanopyMounds(worldRadius: number, seed: number): BorderMound[] {
  const rng = mulberry32(hashSeed(seed, 4421));
  const count = 96;
  const mounds: BorderMound[] = [];
  for (let i = 0; i < count; i++) {
    const baseAngle = (i / count) * Math.PI * 2;
    const angle = baseAngle + (rng() - 0.5) * ((Math.PI * 2) / count) * 0.4;
    const borderR = sampleWorldBorderRadius(angle, worldRadius, seed);
    const offset = 12 + rng() * 26;
    const r = borderR + offset;
    const rx = 56 + rng() * 26;
    const ry = rx * (0.76 + rng() * 0.22);
    mounds.push({
      angle,
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
      rx,
      ry,
      shade: rng(),
      variant: Math.floor(rng() * 3)
    });
  }
  return mounds;
}

function traceOrganicBorderPath(
  ctx: CanvasRenderingContext2D,
  centerX: number,
  centerY: number,
  worldRadius: number,
  seed: number,
  scaleX: number,
  scaleY: number
): void {
  ctx.beginPath();
  for (let i = 0; i <= BORDER_SEGMENTS; i++) {
    const angle = (i / BORDER_SEGMENTS) * Math.PI * 2;
    const r = sampleWorldBorderRadius(angle, worldRadius, seed);
    const px = centerX + Math.cos(angle) * r * scaleX;
    const py = centerY + Math.sin(angle) * r * scaleY;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export class TerrainRenderer {
  private overlayCanvas: HTMLCanvasElement | null = null;
  private overlayCtx: CanvasRenderingContext2D | null = null;
  private overlayKey = '';
  private overlaySpanX = 1360;
  private overlaySpanY = 1360 * GROUND_TILT;
  private vignetteCanvas: HTMLCanvasElement | null = null;
  private beaconGlowCanvas: HTMLCanvasElement | null = null;
  private mistCanvas: HTMLCanvasElement | null = null;

  private ensureOverlayCanvas(): {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
  } | null {
    if (typeof document === 'undefined') return null;
    if (!this.overlayCanvas) {
      this.overlayCanvas = document.createElement('canvas');
      this.overlayCanvas.width = OVERLAY_WIDTH;
      this.overlayCanvas.height = OVERLAY_HEIGHT;
      this.overlayCtx = this.overlayCanvas.getContext('2d');
    }
    if (!this.overlayCanvas || !this.overlayCtx) return null;
    return { canvas: this.overlayCanvas, ctx: this.overlayCtx };
  }

  private ensureVignetteCanvas(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.vignetteCanvas) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const gCtx = c.getContext('2d');
      if (gCtx) {
        const grad = gCtx.createRadialGradient(128, 128, 72, 128, 128, 154);
        grad.addColorStop(0, 'rgba(8, 12, 16, 0)');
        grad.addColorStop(0.76, 'rgba(8, 12, 16, 0.06)');
        grad.addColorStop(1, 'rgba(6, 10, 14, 0.24)');
        gCtx.fillStyle = grad;
        gCtx.fillRect(0, 0, 256, 256);
      }
      this.vignetteCanvas = c;
    }
    return this.vignetteCanvas;
  }

  private ensureBeaconGlowCanvas(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.beaconGlowCanvas) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const gCtx = c.getContext('2d');
      if (gCtx) {
        const grad = gCtx.createRadialGradient(64, 64, 14, 64, 64, 62);
        grad.addColorStop(0, 'rgba(255, 224, 122, 0.36)');
        grad.addColorStop(0.55, 'rgba(255, 198, 86, 0.16)');
        grad.addColorStop(1, 'rgba(255, 178, 60, 0)');
        gCtx.fillStyle = grad;
        gCtx.fillRect(0, 0, 128, 128);
      }
      this.beaconGlowCanvas = c;
    }
    return this.beaconGlowCanvas;
  }

  private ensureMistCanvas(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    if (!this.mistCanvas) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 64;
      const gCtx = c.getContext('2d');
      if (gCtx) {
        gCtx.translate(64, 32);
        gCtx.scale(2, 1);
        const grad = gCtx.createRadialGradient(0, 0, 4, 0, 0, 31);
        grad.addColorStop(0, 'rgba(182, 224, 212, 0.9)');
        grad.addColorStop(0.55, 'rgba(156, 204, 192, 0.42)');
        grad.addColorStop(1, 'rgba(140, 190, 180, 0)');
        gCtx.fillStyle = grad;
        gCtx.fillRect(-32, -32, 64, 64);
      }
      this.mistCanvas = c;
    }
    return this.mistCanvas;
  }

  private bakeMapOverlay(
    map: MapData,
    campSafeRadius: number,
    palette: BiomePalette
  ): void {
    const target = this.ensureOverlayCanvas();
    if (!target) return;

    const { ctx } = target;
    const w = OVERLAY_WIDTH;
    const h = OVERLAY_HEIGHT;
    const spanX = map.worldRadius + 140;
    const spanY = spanX * GROUND_TILT;
    this.overlaySpanX = spanX;
    this.overlaySpanY = spanY;

    const toX = (wx: number) => w * 0.5 + (wx / (spanX * 2)) * w;
    const toY = (wy: number) => h * 0.5 + ((wy * GROUND_TILT) / (spanY * 2)) * h;
    const toWX = (px: number) => ((px - w * 0.5) / w) * (spanX * 2);
    const toWY = (py: number) => (((py - h * 0.5) / h) * (spanY * 2)) / GROUND_TILT;
    const sx = w / (spanX * 2);
    const sy = (h / (spanY * 2)) * GROUND_TILT;

    const imgData = ctx.createImageData(w, h);
    const data = imgData.data;
    const colors = BIOME_ROAD_COLORS[map.biome] ?? BIOME_ROAD_COLORS.woodland;
    const seed = map.seed | 0;

    // 1. Mottled pixel-art turf patches (Bayer-dithered clusters, no blurry gradients)
    for (const gp of map.groundPatches) {
      const minX = Math.max(0, Math.floor(toX(gp.x - gp.rx * 1.15)));
      const maxX = Math.min(w - 1, Math.ceil(toX(gp.x + gp.rx * 1.15)));
      const minY = Math.max(0, Math.floor(toY(gp.y - gp.ry * 1.15)));
      const maxY = Math.min(h - 1, Math.ceil(toY(gp.y + gp.ry * 1.15)));
      const cosA = Math.cos(-gp.angle);
      const sinA = Math.sin(-gp.angle);
      const rgb = gp.shade >= 0 ? colors.patchLight : colors.patchDark;

      for (let py = minY; py <= maxY; py++) {
        const wy = toWY(py);
        const by = (py & 3) * 4;
        for (let px = minX; px <= maxX; px++) {
          const wx = toWX(px);
          const dx = wx - gp.x;
          const dy = wy - gp.y;
          const lx = (dx * cosA - dy * sinA) / Math.max(1, gp.rx);
          const ly = (dx * sinA + dy * cosA) / Math.max(1, gp.ry);
          const d = Math.sqrt(lx * lx + ly * ly);
          if (d > 1.08) continue;
          const n = smoothNoise2D(px * 0.09, py * 0.09, seed + 17) * 0.34 - 0.14;
          const falloff = 1.0 - (d + n);
          if (falloff <= 0) continue;
          const bayer = BAYER_4X4[by + (px & 3)];
          if (falloff > 0.42 || falloff * 1.6 > bayer) {
            const idx = (py * w + px) * 4;
            setPixel(data, idx, rgb, falloff > 0.48 ? 78 : 56);
          }
        }
      }
    }

    // 2. Connect roads seamlessly into the camp plaza & rasterize with pixel-art contours
    const smoothedRoads: Vec2[][] = [];
    for (const rawRoad of map.roads) {
      if (rawRoad.length < 2) continue;
      const first = rawRoad[0];
      const ang = Math.atan2(first.y, first.x);
      const extended: Vec2[] = [
        { x: 0, y: 0 },
        { x: Math.cos(ang) * 95, y: Math.sin(ang) * 95 },
        ...rawRoad
      ];
      smoothedRoads.push(smoothPolyline(extended, 6));
    }

    // Track minimum world-space distance to road/camp centerlines via bounding-box stamping
    const distField = new Float32Array(w * h);
    distField.fill(1000);

    const isRuins = map.biome === 'ruins';
    const maxStampDist = 42;
    for (const road of smoothedRoads) {
      for (let i = 0; i < road.length - 1; i++) {
        const a = road[i];
        const b = road[i + 1];
        const minX = Math.max(0, Math.floor(toX(Math.min(a.x, b.x) - maxStampDist)));
        const maxX = Math.min(w - 1, Math.ceil(toX(Math.max(a.x, b.x) + maxStampDist)));
        const minY = Math.max(0, Math.floor(toY(Math.min(a.y, b.y) - maxStampDist)));
        const maxY = Math.min(h - 1, Math.ceil(toY(Math.max(a.y, b.y) + maxStampDist)));
        for (let py = minY; py <= maxY; py++) {
          const wy = toWY(py);
          const rowOff = py * w;
          for (let px = minX; px <= maxX; px++) {
            const wx = toWX(px);
            const d2 = distToSegmentSq(wx, wy, a.x, a.y, b.x, b.y);
            const d = Math.sqrt(d2);
            const k = rowOff + px;
            if (d < distField[k]) distField[k] = d;
          }
        }
      }
    }

    // Merge organic, noise-perturbed camp clearing plaza into the same distance field
    const plazaBaseR = campSafeRadius * 0.76;
    const plazaPad = plazaBaseR * 1.25 + 48;
    const p1 = (seed * 0.017) % (Math.PI * 2);
    const p2 = (seed * 0.031 + 1.1) % (Math.PI * 2);
    const p3 = (seed * 0.053 + 2.4) % (Math.PI * 2);
    const cMinX = Math.max(0, Math.floor(toX(-plazaPad)));
    const cMaxX = Math.min(w - 1, Math.ceil(toX(plazaPad)));
    const cMinY = Math.max(0, Math.floor(toY(-plazaPad)));
    const cMaxY = Math.min(h - 1, Math.ceil(toY(plazaPad)));
    for (let py = cMinY; py <= cMaxY; py++) {
      const wy = toWY(py);
      const rowOff = py * w;
      for (let px = cMinX; px <= cMaxX; px++) {
        const wx = toWX(px);
        const r = Math.hypot(wx, wy);
        const ang = Math.atan2(wy, wx);
        const lobe =
          1 +
          0.09 * Math.sin(ang * 2 + p1) +
          0.06 * Math.cos(ang * 3 + p2) +
          0.04 * Math.sin(ang * 5 + p3);
        const localPlazaR = plazaBaseR * lobe;
        // Translate camp plaza into equivalent "road centerline distance"
        const effD = r - localPlazaR + 24;
        const k = rowOff + px;
        if (effD < distField[k]) distField[k] = effD;
      }
    }

    // Paint pixel-art dirt / cobble road + camp plaza from perturbed distance field
    for (let py = 0; py < h; py++) {
      const rowOff = py * w;
      const by = (py & 3) * 4;
      const wy = toWY(py);
      for (let px = 0; px < w; px++) {
        const k = rowOff + px;
        const rawD = distField[k];
        if (rawD > 42) continue;

        const wx = toWX(px);
        const edgeNoise =
          (smoothNoise2D(px * 0.14, py * 0.14, seed + 101) - 0.5) * 14 +
          (smoothNoise2D(px * 0.36, py * 0.36, seed + 203) - 0.5) * 5;
        const d = rawD + edgeNoise;
        if (d > 31) continue;

        const bayer = BAYER_4X4[by + (px & 3)];
        const mottle = smoothNoise2D(px * 0.22, py * 0.22, seed + 307);
        const idx = k * 4;

        // Warm darkened hearth dirt directly around the campfire
        const campR = Math.hypot(wx, wy);
        if (campR < 68 + edgeNoise * 0.5) {
          if (campR < 38 || mottle < 0.45) {
            setPixel(data, idx, colors.hearthCore, 195);
          } else {
            setPixel(data, idx, colors.bedDark, 220);
          }
          continue;
        }

        if (d > 27) {
          // 1-2px outer dark recessed turf-to-dirt shadow lip
          if (d < 29 || bayer < 0.38) {
            setPixel(data, idx, colors.lip, 118);
          }
        } else if (d > 22) {
          // Bayer-dithered grass-meets-dirt edge transition
          const t = (27 - d) / 5;
          if (t > bayer) {
            setPixel(data, idx, mottle < 0.5 ? colors.edge : colors.bedDark, 210);
          }
        } else if (d > 8) {
          // Main packed-earth road bed (calm low-frequency mottled dirt clusters)
          if (isRuins) {
            const tileX = ((px + (Math.floor(py / 9) % 2) * 6) % 12);
            const tileY = py % 9;
            if (tileX === 0 || tileY === 0) {
              setPixel(data, idx, colors.lip, 175);
            } else {
              const col = mottle < 0.34 ? colors.bedDark : mottle < 0.72 ? colors.bedMid : colors.bedLight;
              setPixel(data, idx, col, 212);
            }
          } else {
            const col = mottle < 0.32 ? colors.bedDark : mottle < 0.72 ? colors.bedMid : colors.bedLight;
            setPixel(data, idx, col, 216);
          }
        } else {
          // Worn lighter center track
          const col = mottle < 0.48 ? colors.bedLight : colors.center;
          setPixel(data, idx, col, 222);
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);

    // 3. Soft warm campfire radiance & subtle weathered hearth stones (real props are Y-sorted in scenic.ts)
    const cx = Math.round(toX(0));
    const cy = Math.round(toY(0));

    // Warm golden campfire floor radiance
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, GROUND_TILT);
    const hearthGlow = ctx.createRadialGradient(0, 0, 10, 0, 0, 128);
    hearthGlow.addColorStop(0, 'rgba(255, 194, 88, 0.28)');
    hearthGlow.addColorStop(0.45, 'rgba(220, 148, 64, 0.12)');
    hearthGlow.addColorStop(1, 'rgba(220, 148, 64, 0)');
    ctx.fillStyle = hearthGlow;
    ctx.beginPath();
    ctx.arc(0, 0, 128, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle irregular flat paving pebbles tucked loosely around the firepit
    const pebbleAngles = [0.25, 1.05, 1.85, 2.75, 3.65, 4.45, 5.4];
    for (let i = 0; i < pebbleAngles.length; i++) {
      const a = pebbleAngles[i] + ((seed % 11) * 0.04);
      const rr = 46 + ((i * 7 + seed) % 14);
      const stX = Math.round(toX(Math.cos(a) * rr));
      const stY = Math.round(toY(Math.sin(a) * rr));
      const sw = 7 + (i % 3) * 2;
      const sh = 4 + (i % 2);
      ctx.fillStyle = 'rgba(20, 18, 14, 0.28)';
      ctx.fillRect(stX - Math.floor(sw / 2) + 1, stY, sw, sh);
      ctx.fillStyle = 'rgba(104, 106, 98, 0.36)';
      ctx.fillRect(stX - Math.floor(sw / 2), stY - 1, sw, sh);
      ctx.fillStyle = 'rgba(182, 186, 174, 0.18)';
      ctx.fillRect(stX - Math.floor(sw / 2), stY - 1, sw - 2, 1);
    }

    // Asymmetric flat stepping stones at road entrances into camp
    const entryStoneCount = Math.min(5, Math.max(3, map.roads.length));
    for (let i = 0; i < entryStoneCount; i++) {
      const rawRoad = map.roads[i];
      if (!rawRoad || rawRoad.length === 0) continue;
      const baseAng = Math.atan2(rawRoad[0].y, rawRoad[0].x);
      const jitter = (i % 2 === 0 ? 1 : -1) * 0.14;
      const rr = 140 + (i % 2) * 18;
      const stX = Math.round(toX(Math.cos(baseAng + jitter) * rr));
      const stY = Math.round(toY(Math.sin(baseAng + jitter) * rr));
      const sw = 8 + (i % 2) * 2;
      const sh = 5;
      ctx.fillStyle = 'rgba(20, 18, 14, 0.42)';
      ctx.fillRect(stX - Math.floor(sw / 2) + 1, stY - 1, sw, sh);
      ctx.fillStyle = palette.rockSide;
      ctx.fillRect(stX - Math.floor(sw / 2), stY - 2, sw, sh);
      ctx.fillStyle = palette.rockTop;
      ctx.fillRect(stX - Math.floor(sw / 2), stY - 2, sw - 1, 2);
    }

    // 4. Crisp integer-snapped pixel-art ground micro-decals
    const decals = generateBiomeDecals(map, campSafeRadius);
    for (const d of decals) {
      const dx = Math.round(toX(d.x));
      const dy = Math.round(toY(d.y));
      // Keep decals out of road beds
      if (dx >= 0 && dx < w && dy >= 0 && dy < h && distField[dy * w + dx] < 28) continue;

      if (d.kind === 'tuft') {
        ctx.fillStyle = 'rgba(18, 28, 18, 0.42)';
        ctx.fillRect(dx - 1, dy + 1, 3, 1);
        ctx.fillStyle = palette.treeMid;
        ctx.fillRect(dx - 2, dy - 1, 1, 2);
        ctx.fillRect(dx, dy - 2, 1, 3);
        ctx.fillRect(dx + 2, dy - 1, 1, 2);
        ctx.fillStyle = palette.treeTop;
        ctx.fillRect(dx, dy - 2, 1, 1);
      } else if (d.kind === 'flower') {
        ctx.fillStyle = palette.treeDark;
        ctx.fillRect(dx, dy, 1, 2);
        ctx.fillStyle = d.variant === 0 ? '#e3dcb8' : d.variant === 1 ? '#e2c16b' : '#b2a3cc';
        ctx.fillRect(dx, dy - 1, 2, 1);
        ctx.fillRect(dx + 2, dy + 1, 1, 1);
      } else if (d.kind === 'pebble') {
        ctx.fillStyle = 'rgba(16, 20, 18, 0.45)';
        ctx.fillRect(dx, dy + 1, 3, 1);
        ctx.fillStyle = palette.rockSide;
        ctx.fillRect(dx - 1, dy, 3, 1);
        ctx.fillStyle = palette.rockTop;
        ctx.fillRect(dx - 1, dy - 1, 2, 1);
      } else if (d.kind === 'moss') {
        ctx.fillStyle = 'rgba(30, 52, 30, 0.5)';
        ctx.fillRect(dx - 2, dy, 5, 2);
        ctx.fillStyle = palette.treeMid;
        ctx.fillRect(dx - 2, dy - 1, 4, 2);
      } else if (d.kind === 'crack') {
        ctx.fillStyle = 'rgba(20, 18, 16, 0.52)';
        ctx.fillRect(dx - 3, dy, 2, 1);
        ctx.fillRect(dx - 1, dy + 1, 2, 1);
        ctx.fillRect(dx + 1, dy, 2, 1);
      } else if (d.kind === 'ember') {
        ctx.fillStyle = 'rgba(26, 14, 12, 0.55)';
        ctx.fillRect(dx - 1, dy, 3, 2);
        ctx.fillStyle = d.variant === 0 ? 'rgba(208, 102, 46, 0.8)' : 'rgba(162, 68, 34, 0.72)';
        ctx.fillRect(dx, dy, 1, 1);
      } else if (d.kind === 'reed') {
        ctx.fillStyle = palette.treeDark;
        ctx.fillRect(dx - 1, dy - 3, 1, 4);
        ctx.fillRect(dx + 1, dy - 4, 1, 5);
        ctx.fillStyle = palette.treeTop;
        ctx.fillRect(dx + 1, dy - 4, 1, 1);
      } else if (d.kind === 'slab') {
        ctx.fillStyle = 'rgba(18, 22, 20, 0.42)';
        ctx.fillRect(dx - 2, dy + 1, 6, 3);
        ctx.fillStyle = palette.rockSide;
        ctx.fillRect(dx - 3, dy, 6, 3);
        ctx.fillStyle = palette.rockTop;
        ctx.fillRect(dx - 3, dy, 5, 1);
      }
    }

    // 5. Organic scalloped pixel-art world-border rim & framing mounds
    ctx.save();
    traceOrganicBorderPath(ctx, w * 0.5, h * 0.5, map.worldRadius, map.seed, sx, sy);
    ctx.strokeStyle = 'rgba(10, 14, 14, 0.42)';
    ctx.lineWidth = Math.max(8, Math.round(28 * sx));
    ctx.stroke();
    ctx.restore();

    const mounds = buildBorderCanopyMounds(map.worldRadius, map.seed);
    const rockyBorder = map.biome === 'ashen' || map.biome === 'highlands' || map.biome === 'ruins';
    for (const m of mounds) {
      const mx = Math.round(toX(m.x));
      const my = Math.round(toY(m.y));
      const mr = Math.max(8, Math.round(m.rx * sx * 0.78));
      const mh = Math.max(6, Math.round(m.ry * sy * 0.78));

      // Pixel-stepped stacked rects give crisp foliage/crag silhouette instead of smooth ovals
      ctx.fillStyle = 'rgba(8, 12, 12, 0.5)';
      ctx.fillRect(mx - mr + 2, my - mh + 3, mr * 2, mh * 2);

      ctx.fillStyle = palette.outer;
      ctx.fillRect(mx - mr, my - mh + 3, mr * 2, mh * 2 - 6);
      ctx.fillRect(mx - mr + 3, my - mh, mr * 2 - 6, mh * 2);

      ctx.fillStyle = rockyBorder ? palette.rockSide : palette.treeDark;
      ctx.fillRect(mx - mr + 3, my - mh + 2, mr * 2 - 8, mh * 2 - 6);

      if (m.shade > 0.32) {
        ctx.fillStyle = rockyBorder ? palette.rockTop : palette.treeMid;
        ctx.globalAlpha = rockyBorder ? 0.34 : 0.45;
        ctx.fillRect(mx - mr + 4, my - mh + 3, Math.round(mr * 0.9), Math.round(mh * 0.7));
        ctx.globalAlpha = 1;
      }
    }
  }

  drawBackground(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    cam: Camera,
    vp: Viewport,
    assets: AssetManager,
    palette: BiomePalette
  ): void {
    const zoom = cam.zoom;
    const center = worldToScreen(0, 0, 0, cam, vp);
    const map = state.map;

    // 1. Tiled outer framing texture
    const outerPat = assets.getPattern(ctx, assets.resolveBiomeOuterTexture(map.biome));
    if (outerPat) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = outerPat;
      ctx.translate(center.x, center.y);
      ctx.scale(zoom * TERRAIN_PATTERN_SCALE, zoom * TERRAIN_PATTERN_SCALE * GROUND_TILT);
      const effX = zoom * TERRAIN_PATTERN_SCALE;
      const effY = effX * GROUND_TILT;
      const halfW = vp.width / effX + Math.abs(center.x) / effX + 512;
      const halfH = vp.height / effY + Math.abs(center.y) / effY + 512;
      ctx.fillRect(-halfW, -halfH, halfW * 2, halfH * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = palette.outer;
      ctx.fillRect(0, 0, vp.width, vp.height);
    }

    // 2. Clipped organic wavy world ground fill
    const groundPat = assets.getPattern(ctx, assets.resolveBiomeGroundTexture(map.biome));
    ctx.save();
    traceOrganicBorderPath(
      ctx,
      center.x,
      center.y,
      map.worldRadius,
      map.seed,
      zoom,
      zoom * GROUND_TILT
    );
    if (groundPat) {
      ctx.clip();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(center.x, center.y);
      ctx.scale(zoom * TERRAIN_PATTERN_SCALE, zoom * TERRAIN_PATTERN_SCALE * GROUND_TILT);
      ctx.fillStyle = groundPat;
      const wr = (map.worldRadius + 48) / TERRAIN_PATTERN_SCALE;
      ctx.fillRect(-wr, -wr, wr * 2, wr * 2);
    } else {
      ctx.fillStyle = palette.base;
      ctx.fill();
    }
    ctx.restore();

    // 3. Cached pixel-art terrain overlay (nearest-neighbor blit for crisp pixel edges)
    const key = `${map.seed}:${map.biome}:${map.worldRadius}:${state.camp.safeRadius}:${map.roads.length}`;
    if (key !== this.overlayKey) {
      this.overlayKey = key;
      this.bakeMapOverlay(map, state.camp.safeRadius, palette);
    }
    if (this.overlayCanvas) {
      const destW = this.overlaySpanX * 2 * zoom;
      const destH = this.overlaySpanY * 2 * zoom;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        this.overlayCanvas,
        center.x - destW * 0.5,
        center.y - destH * 0.5,
        destW,
        destH
      );
      ctx.restore();
    }

    // 4. Subtle native-resolution camp safe-zone marker & Day upgrade beacon
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 224, 150, 0.18)';
    ctx.lineWidth = Math.max(1, 1.8 * zoom);
    ctx.setLineDash([6 * zoom, 8 * zoom]);
    ctx.beginPath();
    ctx.ellipse(
      center.x,
      center.y,
      state.camp.safeRadius * zoom,
      state.camp.safeRadius * GROUND_TILT * zoom,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
    ctx.restore();

    if (state.phase === 'DAY' && hasAnyAffordableCampAction(state.camp, state.resources)) {
      const pulse = 1 + Math.sin(state.time * 3.2) * 0.08;
      const beacon = this.ensureBeaconGlowCanvas();
      if (beacon) {
        const bw = 178 * pulse * zoom;
        const bh = bw * GROUND_TILT;
        ctx.save();
        ctx.globalAlpha = 0.72 + Math.sin(state.time * 3.2) * 0.18;
        ctx.drawImage(beacon, center.x - bw * 0.5, center.y - bh * 0.5, bw, bh);
        ctx.restore();
      }
    }
  }

  drawAmbientAtmosphere(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    cam: Camera,
    vp: Viewport,
    reducedMotion: boolean
  ): void {
    const vig = this.ensureVignetteCanvas();
    if (vig) {
      ctx.drawImage(vig, 0, 0, vp.width, vp.height);
    }

    if (reducedMotion) return;

    const biome = state.map.biome;
    const isDark = state.phase === 'DUSK' || state.phase === 'NIGHT';
    const t = state.time;
    const w = Math.max(1, vp.width);
    const h = Math.max(1, vp.height);

    ctx.save();
    for (let i = 0; i < AMBIENT_MOTE_COUNT; i++) {
      const s1 = (Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1;
      const s2 = (Math.sin(i * 78.233 + 1.618) * 24634.6345) % 1;
      const rx = s1 < 0 ? s1 + 1 : s1;
      const ry = s2 < 0 ? s2 + 1 : s2;

      let driftX = 0;
      let driftY = 0;
      let size = 2;
      let color = '#e6f5b0';
      let alpha = 0.32;

      if (biome === 'woodland') {
        driftX = Math.sin(t * (0.4 + rx * 0.3) + i) * 28 + t * 8 * (rx - 0.5);
        driftY = Math.cos(t * (0.5 + ry * 0.3) + i * 1.7) * 22 - t * (isDark ? 4 : 6);
        color = isDark ? '#ffe885' : '#e8f0b8';
        alpha = isDark ? 0.35 + Math.sin(t * 3.5 + i * 2.1) * 0.28 : 0.24;
        size = isDark ? 3 : 2;
      } else if (biome === 'ashen') {
        driftX = Math.sin(t * 0.9 + i) * 18 + t * 14;
        driftY = -t * (26 + ry * 24);
        color = i % 3 === 0 ? '#ff9d42' : '#e8662e';
        alpha = 0.35 + Math.sin(t * 5 + i) * 0.16;
        size = i % 2 === 0 ? 3 : 2;
      } else if (biome === 'fen') {
        driftX = Math.sin(t * 0.3 + i) * 24 + t * 9;
        driftY = Math.cos(t * 0.35 + i * 1.3) * 12;
        color = '#9be0d4';
        alpha = 0.18 + Math.sin(t * 2 + i) * 0.08;
        size = 3;
      } else if (biome === 'highlands') {
        driftX = t * (48 + rx * 28);
        driftY = t * (16 + ry * 12);
        color = '#d2e0df';
        alpha = 0.18;
        size = 2;
      } else {
        driftX = Math.sin(t * 0.38 + i * 1.1) * 20;
        driftY = -t * (7 + ry * 6) + Math.cos(t * 0.42 + i) * 10;
        color = i % 2 === 0 ? '#c8e0c2' : '#e6d39c';
        alpha = 0.24 + Math.sin(t * 2.4 + i) * 0.1;
        size = 2;
      }

      const px = Math.round((((rx * w - cam.x * 0.35 + driftX) % w) + w) % w);
      const py = Math.round((((ry * h - cam.y * 0.25 + driftY) % h) + h) % h);
      ctx.globalAlpha = Math.max(0.05, alpha);
      ctx.fillStyle = color;
      if (biome === 'highlands') {
        ctx.fillRect(px, py, 8, 2);
      } else {
        ctx.fillRect(px, py, size, size);
      }
    }

    // Soft layered drifting ground mist bands in Fen and Ruins
    if (biome === 'fen' || biome === 'ruins') {
      const mist = this.ensureMistCanvas();
      for (let m = 0; m < 7; m++) {
        const mw = 320 + (m % 3) * 140;
        const mh = 96 + (m % 2) * 34;
        const speed = 10 + (m % 3) * 5;
        const mx = ((((m * 290 + t * speed - cam.x * 0.22) % (w + mw)) + (w + mw)) % (w + mw)) - mw * 0.5;
        const my = ((m * 118 + 75 - cam.y * 0.14) % h + h) % h;
        ctx.globalAlpha = biome === 'fen' ? 0.13 : 0.10;
        if (mist) {
          ctx.drawImage(mist, mx - mw * 0.5, my - mh * 0.5, mw, mh);
        } else {
          ctx.fillStyle = biome === 'fen' ? '#88c4b8' : '#9eb8a8';
          ctx.beginPath();
          ctx.ellipse(mx, my, mw * 0.5, mh * 0.35, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (biome === 'woodland' && !isDark) {
      // Subtle warm sunlit canopy dapples during Woodland Day
      const mist = this.ensureMistCanvas();
      if (mist) {
        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        for (let m = 0; m < 4; m++) {
          const mw = 260 + (m % 2) * 110;
          const mh = 120 + (m % 2) * 40;
          const mx = ((((m * 360 + Math.sin(t * 0.25 + m) * 40 - cam.x * 0.25) % (w + mw)) + (w + mw)) % (w + mw)) - mw * 0.5;
          const my = ((m * 190 + 110 - cam.y * 0.18) % h + h) % h;
          ctx.globalAlpha = 0.065;
          ctx.drawImage(mist, mx - mw * 0.5, my - mh * 0.5, mw, mh);
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }
}
