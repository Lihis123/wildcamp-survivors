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

const OVERLAY_WIDTH = 1600;
const OVERLAY_HEIGHT = 1160;
const BORDER_SEGMENTS = 72;
const AMBIENT_MOTE_COUNT = 24;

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
  const targetCount = 200;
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
    const angle = baseAngle + (rng() - 0.5) * (Math.PI * 2 / count) * 0.4;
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
  private overlaySpanX = 1380;
  private overlaySpanY = 1380 * GROUND_TILT;
  private vignetteCanvas: HTMLCanvasElement | null = null;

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
        const grad = gCtx.createRadialGradient(128, 128, 68, 128, 128, 152);
        grad.addColorStop(0, 'rgba(8, 12, 16, 0)');
        grad.addColorStop(0.72, 'rgba(8, 12, 16, 0.08)');
        grad.addColorStop(1, 'rgba(6, 10, 14, 0.28)');
        gCtx.fillStyle = grad;
        gCtx.fillRect(0, 0, 256, 256);
      }
      this.vignetteCanvas = c;
    }
    return this.vignetteCanvas;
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
    const spanX = map.worldRadius + 160;
    const spanY = spanX * GROUND_TILT;
    this.overlaySpanX = spanX;
    this.overlaySpanY = spanY;

    const toX = (wx: number) => w * 0.5 + (wx / (spanX * 2)) * w;
    const toY = (wy: number) => h * 0.5 + ((wy * GROUND_TILT) / (spanY * 2)) * h;
    const sx = w / (spanX * 2);
    const sy = (h / (spanY * 2)) * GROUND_TILT;

    ctx.clearRect(0, 0, w, h);

    // 1. Soft feathered ground patches (radial gradients with subtle 2-lobe overlap)
    for (const gp of map.groundPatches) {
      const px = toX(gp.x);
      const py = toY(gp.y);
      const rx = gp.rx * sx;
      const ry = gp.ry * sy;
      const color = gp.shade >= 0 ? palette.patchLight : palette.patchDark;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(gp.angle);
      ctx.scale(1, ry / Math.max(1, rx));
      const grad = ctx.createRadialGradient(0, 0, rx * 0.08, 0, 0, rx);
      grad.addColorStop(0, color);
      grad.addColorStop(0.62, color);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 2. Multi-pass smooth winding roads
    const roadRng = mulberry32(hashSeed(map.seed, 5507));
    const isRuins = map.biome === 'ruins';
    for (const rawRoad of map.roads) {
      if (rawRoad.length < 2) continue;
      const smooth = smoothPolyline(rawRoad, 6);
      const strokePath = () => {
        ctx.beginPath();
        ctx.moveTo(toX(smooth[0].x), toY(smooth[0].y));
        for (let i = 1; i < smooth.length; i++) {
          ctx.lineTo(toX(smooth[i].x), toY(smooth[i].y));
        }
        ctx.stroke();
      };

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Pass 1: Soft dark verge / shoulder
      ctx.strokeStyle = 'rgba(18, 22, 18, 0.32)';
      ctx.globalAlpha = 0.72;
      ctx.lineWidth = 66 * sx;
      strokePath();

      // Pass 2: Main packed dirt / stone path bed
      ctx.strokeStyle = palette.road;
      ctx.globalAlpha = isRuins ? 0.38 : 0.56;
      ctx.lineWidth = 44 * sx;
      strokePath();

      // Pass 3: Worn lighter center track
      ctx.strokeStyle = 'rgba(222, 206, 174, 0.38)';
      ctx.globalAlpha = isRuins ? 0.24 : 0.42;
      ctx.lineWidth = 20 * sx;
      strokePath();

      // Ruins biome: weathered stepping-stone flagstones along smoothed curve
      if (isRuins) {
        ctx.globalAlpha = 0.65;
        for (let i = 1; i < smooth.length - 1; i += 2) {
          const prev = smooth[i - 1];
          const curr = smooth[i];
          const ang = Math.atan2(curr.y - prev.y, curr.x - prev.x);
          const sw = (14 + roadRng() * 8) * sx;
          const sh = (9 + roadRng() * 5) * sy;
          const jx = (roadRng() - 0.5) * 14 * sx;
          const jy = (roadRng() - 0.5) * 10 * sy;
          ctx.save();
          ctx.translate(toX(curr.x) + jx, toY(curr.y) + jy);
          ctx.rotate(ang + (roadRng() - 0.5) * 0.25);
          ctx.fillStyle = 'rgba(42, 48, 42, 0.55)';
          ctx.fillRect(-sw * 0.5 + 1.5, -sh * 0.5 + 1.5, sw, sh);
          ctx.fillStyle = roadRng() > 0.5 ? '#6c776e' : '#5e6a61';
          ctx.fillRect(-sw * 0.5, -sh * 0.5, sw, sh);
          ctx.fillStyle = 'rgba(182, 194, 178, 0.22)';
          ctx.fillRect(-sw * 0.5, -sh * 0.5, sw, sh * 0.3);
          ctx.restore();
        }
      }

      // Pass 4: Tiny pebbles & tufts along road shoulders
      ctx.globalAlpha = 0.72;
      for (let i = 1; i < smooth.length - 1; i++) {
        if (roadRng() > 0.55) continue;
        const a = smooth[i - 1];
        const b = smooth[i];
        const nx = -(b.y - a.y);
        const ny = b.x - a.x;
        const len = Math.hypot(nx, ny) || 1;
        const side = roadRng() > 0.5 ? 1 : -1;
        const dist = 24 + roadRng() * 14;
        const px = toX(b.x + (nx / len) * side * dist);
        const py = toY(b.y + (ny / len) * side * dist);
        if (roadRng() > 0.45) {
          ctx.fillStyle = 'rgba(40, 44, 38, 0.45)';
          ctx.fillRect(px + 1, py + 1, 3 * sx, 2.2 * sy);
          ctx.fillStyle = palette.rockTop;
          ctx.fillRect(px, py, 3 * sx, 2.2 * sy);
        } else {
          ctx.fillStyle = palette.treeMid;
          ctx.fillRect(px - 1, py, 2.2 * sx, 3.6 * sy);
          ctx.fillRect(px + 1.5, py - 1, 2.2 * sx, 4 * sy);
        }
      }
      ctx.restore();
    }

    // 3. Feathered Camp Clearing + warm hearth stones
    const cx = toX(0);
    const cy = toY(0);
    const clearRx = campSafeRadius * 0.96 * sx;
    const clearRy = campSafeRadius * 0.96 * sy;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, clearRy / Math.max(1, clearRx));
    const clearGrad = ctx.createRadialGradient(0, 0, clearRx * 0.14, 0, 0, clearRx);
    clearGrad.addColorStop(0, 'rgba(176, 138, 88, 0.46)');
    clearGrad.addColorStop(0.55, 'rgba(156, 124, 82, 0.28)');
    clearGrad.addColorStop(1, 'rgba(156, 124, 82, 0)');
    ctx.fillStyle = clearGrad;
    ctx.beginPath();
    ctx.arc(0, 0, clearRx, 0, Math.PI * 2);
    ctx.fill();

    // Inner warm scorched/packed hearth circle
    const hearthR = 74 * sx;
    const hearthGrad = ctx.createRadialGradient(0, 0, hearthR * 0.1, 0, 0, hearthR);
    hearthGrad.addColorStop(0, 'rgba(92, 66, 44, 0.55)');
    hearthGrad.addColorStop(0.7, 'rgba(128, 96, 62, 0.28)');
    hearthGrad.addColorStop(1, 'rgba(128, 96, 62, 0)');
    ctx.fillStyle = hearthGrad;
    ctx.beginPath();
    ctx.arc(0, 0, hearthR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Subtle flat hearth stepping stones around the campfire
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.15;
      const rr = 64 + (i % 2) * 8;
      const stX = toX(Math.cos(a) * rr);
      const stY = toY(Math.sin(a) * rr);
      ctx.save();
      ctx.fillStyle = 'rgba(28, 24, 20, 0.35)';
      ctx.beginPath();
      ctx.ellipse(stX + 1.5, stY + 1.5, 8.5 * sx, 6.5 * sy, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.rockSide;
      ctx.beginPath();
      ctx.ellipse(stX, stY, 8 * sx, 6 * sy, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.rockTop;
      ctx.beginPath();
      ctx.ellipse(stX - 1.5, stY - 1.2, 4.5 * sx, 3.2 * sy, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 4. Micro-decals (grass tufts, flowers, moss, pebbles, cracks, reeds, embers, slabs)
    const decals = generateBiomeDecals(map, campSafeRadius);
    for (const d of decals) {
      const dx = toX(d.x);
      const dy = toY(d.y);
      const u = d.size * sx;
      if (d.kind === 'tuft') {
        ctx.fillStyle = 'rgba(18, 28, 18, 0.34)';
        ctx.fillRect(dx - 2 * u, dy + 1 * u, 5 * u, 1.8 * u);
        ctx.fillStyle = palette.treeMid;
        ctx.fillRect(dx - 2 * u, dy - 2.2 * u, 1.6 * u, 3.4 * u);
        ctx.fillRect(dx, dy - 3.2 * u, 1.6 * u, 4.4 * u);
        ctx.fillRect(dx + 2 * u, dy - 1.8 * u, 1.6 * u, 3 * u);
        ctx.fillStyle = palette.treeTop;
        ctx.fillRect(dx, dy - 3.2 * u, 1.6 * u, 1.5 * u);
      } else if (d.kind === 'flower') {
        ctx.fillStyle = palette.treeDark;
        ctx.fillRect(dx - 1 * u, dy, 1.5 * u, 2.2 * u);
        ctx.fillStyle = d.variant === 0 ? '#e3dcb8' : d.variant === 1 ? '#e2c16b' : '#b2a3cc';
        ctx.fillRect(dx - 1.4 * u, dy - 1.4 * u, 2.4 * u, 2.2 * u);
        ctx.fillRect(dx + 2.4 * u, dy + 0.4 * u, 2.1 * u, 1.9 * u);
      } else if (d.kind === 'pebble') {
        ctx.fillStyle = 'rgba(18, 20, 18, 0.36)';
        ctx.fillRect(dx - 1.5 * u + 1, dy - 1 * u + 1, 4.4 * u, 3.2 * u);
        ctx.fillStyle = palette.rockSide;
        ctx.fillRect(dx - 1.5 * u, dy - 1 * u, 4.2 * u, 3 * u);
        ctx.fillStyle = palette.rockTop;
        ctx.fillRect(dx - 1.5 * u, dy - 1 * u, 2.4 * u, 1.4 * u);
      } else if (d.kind === 'moss') {
        ctx.fillStyle = 'rgba(34, 58, 32, 0.42)';
        ctx.beginPath();
        ctx.ellipse(dx + 1, dy + 1, 5.5 * u, 3.8 * sy, d.angle, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = palette.treeMid;
        ctx.beginPath();
        ctx.ellipse(dx, dy, 4.8 * u, 3.2 * sy, d.angle, 0, Math.PI * 2);
        ctx.fill();
      } else if (d.kind === 'crack') {
        ctx.strokeStyle = 'rgba(20, 18, 16, 0.46)';
        ctx.lineWidth = Math.max(1, 1.6 * sx);
        ctx.beginPath();
        ctx.moveTo(dx - 6 * u, dy - 2 * u);
        ctx.lineTo(dx - 1 * u, dy + 1 * u);
        ctx.lineTo(dx + 5 * u, dy - 1.5 * u);
        ctx.stroke();
      } else if (d.kind === 'ember') {
        ctx.fillStyle = 'rgba(28, 16, 12, 0.5)';
        ctx.beginPath();
        ctx.ellipse(dx, dy, 4 * u, 2.6 * sy, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = d.variant === 0 ? 'rgba(208, 102, 46, 0.72)' : 'rgba(162, 68, 34, 0.65)';
        ctx.fillRect(dx - 1.5 * u, dy - 1 * u, 2.8 * u, 2.2 * u);
      } else if (d.kind === 'reed') {
        ctx.fillStyle = palette.treeDark;
        ctx.fillRect(dx - 2 * u, dy - 5 * u, 1.5 * u, 6 * u);
        ctx.fillRect(dx + 1 * u, dy - 6.5 * u, 1.5 * u, 7.5 * u);
        ctx.fillStyle = palette.treeTop;
        ctx.fillRect(dx + 1 * u, dy - 6.5 * u, 1.5 * u, 2.2 * u);
      } else if (d.kind === 'slab') {
        ctx.save();
        ctx.translate(dx, dy);
        ctx.rotate(d.angle * 0.25);
        ctx.fillStyle = 'rgba(20, 24, 22, 0.35)';
        ctx.fillRect(-5 * u + 1, -3 * u + 1, 10 * u, 6 * u);
        ctx.fillStyle = palette.rockSide;
        ctx.fillRect(-5 * u, -3 * u, 10 * u, 6 * u);
        ctx.fillStyle = palette.rockTop;
        ctx.fillRect(-5 * u, -3 * u, 10 * u, 2 * u);
        ctx.restore();
      }
    }

    // 5. Organic scalloped world-border shadow rim & dense outer framing mounds
    ctx.save();
    traceOrganicBorderPath(ctx, cx, cy, map.worldRadius, map.seed, sx, sy);
    ctx.strokeStyle = 'rgba(10, 14, 14, 0.42)';
    ctx.lineWidth = 34 * sx;
    ctx.stroke();
    ctx.restore();

    const mounds = buildBorderCanopyMounds(map.worldRadius, map.seed);
    const rockyBorder = map.biome === 'ashen' || map.biome === 'highlands' || map.biome === 'ruins';
    for (const m of mounds) {
      const mx = toX(m.x);
      const my = toY(m.y);
      const mrx = m.rx * sx;
      const mry = m.ry * sy;
      // Ground cast shadow inward
      ctx.fillStyle = 'rgba(8, 12, 12, 0.52)';
      ctx.beginPath();
      ctx.ellipse(mx + 4 * sx, my + 6 * sy, mrx * 1.05, mry * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();

      // Main mound body
      ctx.fillStyle = palette.outer;
      ctx.beginPath();
      ctx.ellipse(mx, my, mrx, mry, 0, 0, Math.PI * 2);
      ctx.fill();

      // Mid canopy / ledge bevel
      ctx.fillStyle = rockyBorder ? palette.rockSide : palette.treeDark;
      ctx.beginPath();
      ctx.ellipse(mx - 3 * sx, my - 4 * sy, mrx * 0.78, mry * 0.76, 0, 0, Math.PI * 2);
      ctx.fill();

      // Soft top-left highlight cluster
      if (m.shade > 0.32) {
        ctx.fillStyle = rockyBorder ? palette.rockTop : palette.treeMid;
        ctx.globalAlpha = rockyBorder ? 0.36 : 0.48;
        ctx.beginPath();
        ctx.ellipse(mx - 9 * sx, my - 10 * sy, mrx * 0.44, mry * 0.38, 0, 0, Math.PI * 2);
        ctx.fill();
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

    // 3. Cached pre-baked terrain overlay (patches, smooth roads, clearing, decals, rim)
    const key = `${map.seed}:${map.biome}:${map.worldRadius}:${state.camp.safeRadius}:${map.roads.length}`;
    if (key !== this.overlayKey) {
      this.overlayKey = key;
      this.bakeMapOverlay(map, state.camp.safeRadius, palette);
    }
    if (this.overlayCanvas) {
      const destW = this.overlaySpanX * 2 * zoom;
      const destH = this.overlaySpanY * 2 * zoom;
      ctx.drawImage(
        this.overlayCanvas,
        center.x - destW * 0.5,
        center.y - destH * 0.5,
        destW,
        destH
      );
    }

    // 4. Crisp native-resolution camp safe-zone ring & Day upgrade beacon
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 224, 150, 0.28)';
    ctx.lineWidth = Math.max(1.5, 2.5 * zoom);
    ctx.setLineDash([8 * zoom, 8 * zoom]);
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
      const pulse = 1 + Math.sin(state.time * 4) * 0.08;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 214, 102, 0.65)';
      ctx.lineWidth = Math.max(2, 3.2 * zoom);
      ctx.beginPath();
      ctx.ellipse(
        center.x,
        center.y,
        76 * pulse * zoom,
        76 * pulse * GROUND_TILT * zoom,
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
      ctx.restore();
    }
  }

  drawAmbientAtmosphere(
    ctx: CanvasRenderingContext2D,
    state: GameState,
    cam: Camera,
    vp: Viewport,
    reducedMotion: boolean
  ): void {
    // Soft cached corner vignette for depth without hurting readability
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
      // Deterministic per-mote seeds
      const s1 = (Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1;
      const s2 = (Math.sin(i * 78.233 + 1.618) * 24634.6345) % 1;
      const rx = s1 < 0 ? s1 + 1 : s1;
      const ry = s2 < 0 ? s2 + 1 : s2;

      let driftX = 0;
      let driftY = 0;
      let radius = 2.0;
      let color = '#e6f5b0';
      let alpha = 0.35;

      if (biome === 'woodland') {
        driftX = Math.sin(t * (0.4 + rx * 0.3) + i) * 28 + t * 8 * (rx - 0.5);
        driftY = Math.cos(t * (0.5 + ry * 0.3) + i * 1.7) * 22 - t * (isDark ? 4 : 6);
        color = isDark ? '#ffe885' : '#e8f0b8';
        alpha = isDark ? 0.35 + Math.sin(t * 3.5 + i * 2.1) * 0.28 : 0.24;
        radius = isDark ? 2.4 : 1.8;
      } else if (biome === 'ashen') {
        driftX = Math.sin(t * 0.9 + i) * 18 + t * 14;
        driftY = -t * (26 + ry * 24);
        color = i % 3 === 0 ? '#ff9d42' : '#e8662e';
        alpha = 0.32 + Math.sin(t * 5 + i) * 0.16;
        radius = i % 2 === 0 ? 2.0 : 1.4;
      } else if (biome === 'fen') {
        driftX = Math.sin(t * 0.3 + i) * 24 + t * 9;
        driftY = Math.cos(t * 0.35 + i * 1.3) * 12;
        color = '#9be0d4';
        alpha = 0.16 + Math.sin(t * 2 + i) * 0.08;
        radius = 2.8 + (i % 3) * 1.6;
      } else if (biome === 'highlands') {
        driftX = t * (48 + rx * 28);
        driftY = t * (16 + ry * 12);
        color = '#d2e0df';
        alpha = 0.18;
        radius = 1.6;
      } else {
        // ruins
        driftX = Math.sin(t * 0.38 + i * 1.1) * 20;
        driftY = -t * (7 + ry * 6) + Math.cos(t * 0.42 + i) * 10;
        color = i % 2 === 0 ? '#c8e0c2' : '#e6d39c';
        alpha = 0.24 + Math.sin(t * 2.4 + i) * 0.1;
        radius = 2.0;
      }

      const px = (((rx * w - cam.x * 0.35 + driftX) % w) + w) % w;
      const py = (((ry * h - cam.y * 0.25 + driftY) % h) + h) % h;
      ctx.globalAlpha = Math.max(0.05, alpha);
      ctx.fillStyle = color;
      if (biome === 'highlands') {
        ctx.fillRect(px, py, 8, 1.5);
      } else {
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }
}
