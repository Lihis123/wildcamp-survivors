import { BIOME_PALETTES_LIVE, getAffixDef, getEnemyDef } from '../content/index';
import { getElementMeta } from '../engine/elements';
import { getStatusRenderHint } from '../engine/statuses';
import type {
  BiomeId,
  BiomePalette,
  CampState,
  CampStructure,
  CompanionInstance,
  DayEvent,
  EnemyInstance,
  GroundZone,
  Obstacle,
  Pickup,
  PlayerState,
  Projectile,
  Shrine,
  SpawnPortal,
  TrainerId,
  VisualEffect
} from '../engine/types';
import {
  computeCompanionAnimPose,
  computeEnemyAnimPose,
  computePlayerAnimPose
} from './animation';
import { assetManager, type AssetManager } from './assets';
import { GROUND_TILT } from './projection';
import type { CampWallSegment } from './scenic';

export type { BiomePalette };
export const BIOME_PALETTES: Record<string, BiomePalette> = BIOME_PALETTES_LIVE;

let cachedLanternGlowCanvas: HTMLCanvasElement | null = null;
function getLanternGlowCanvas(): HTMLCanvasElement | null {
  if (cachedLanternGlowCanvas) return cachedLanternGlowCanvas;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const grad = gCtx.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255, 224, 130, 0.95)');
  grad.addColorStop(1, 'rgba(255, 168, 56, 0)');
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, 64, 64);
  cachedLanternGlowCanvas = c;
  return c;
}

function drawElementGlyphBadge(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  glyph: string,
  highContrast: boolean
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = highContrast ? '#ffffff' : '#0e1117';
  ctx.lineWidth = highContrast ? 1.8 : 1.1;
  ctx.stroke();
  if (radius >= 4.8) {
    ctx.fillStyle = '#0e1117';
    ctx.font = `900 ${Math.max(7, Math.round(radius * 1.45))}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, x, y + 0.5);
  }
}

let cachedSoftShadowCanvas: HTMLCanvasElement | null = null;
function getSoftShadowCanvas(): HTMLCanvasElement | null {
  if (cachedSoftShadowCanvas) return cachedSoftShadowCanvas;
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const gCtx = c.getContext('2d');
  if (!gCtx) return null;
  const grad = gCtx.createRadialGradient(32, 32, 4, 32, 32, 31);
  grad.addColorStop(0, 'rgba(8, 12, 14, 0.92)');
  grad.addColorStop(0.55, 'rgba(8, 12, 14, 0.52)');
  grad.addColorStop(1, 'rgba(8, 12, 14, 0)');
  gCtx.fillStyle = grad;
  gCtx.fillRect(0, 0, 64, 64);
  cachedSoftShadowCanvas = c;
  return c;
}

export function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  radius: number,
  z: number,
  zoom: number,
  alpha = 0.34
): void {
  const shrink = Math.max(0.5, 1 - z * 0.008);
  const rx = radius * shrink * zoom * 1.18;
  const ry = rx * GROUND_TILT * 0.68;
  const sprite = getSoftShadowCanvas();
  ctx.save();
  if (sprite) {
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha * 0.95));
    ctx.drawImage(sprite, sx - rx, sy - ry, rx * 2, ry * 2);
  } else {
    ctx.fillStyle = `rgba(10, 12, 16, ${alpha})`;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const pondCanvasCache = new Map<string, HTMLCanvasElement>();

const POND_BAYER_4X4 = [
  0 / 16, 8 / 16, 2 / 16, 10 / 16,
  12 / 16, 4 / 16, 14 / 16, 6 / 16,
  3 / 16, 11 / 16, 1 / 16, 9 / 16,
  15 / 16, 7 / 16, 13 / 16, 5 / 16
];

interface PondTheme {
  bankOuter: readonly [number, number, number];
  bankLip: readonly [number, number, number];
  wallDark: readonly [number, number, number];
  wallMid: readonly [number, number, number];
  foam: readonly [number, number, number];
  shallow: readonly [number, number, number];
  mid: readonly [number, number, number];
  deep: readonly [number, number, number];
}

const POND_THEMES: Record<string, PondTheme> = {
  woodland: {
    bankOuter: [28, 42, 28],
    bankLip: [84, 72, 54],
    wallDark: [44, 36, 28],
    wallMid: [60, 50, 38],
    foam: [86, 132, 138],
    shallow: [52, 98, 110],
    mid: [38, 76, 89],
    deep: [28, 58, 71]
  },
  fen: {
    bankOuter: [20, 34, 28],
    bankLip: [64, 62, 44],
    wallDark: [36, 34, 24],
    wallMid: [50, 48, 34],
    foam: [78, 122, 112],
    shallow: [44, 88, 82],
    mid: [30, 68, 64],
    deep: [22, 50, 50]
  },
  highlands: {
    bankOuter: [34, 42, 40],
    bankLip: [94, 102, 98],
    wallDark: [46, 54, 56],
    wallMid: [66, 74, 76],
    foam: [108, 146, 158],
    shallow: [62, 102, 118],
    mid: [44, 78, 96],
    deep: [32, 58, 74]
  },
  ruins: {
    bankOuter: [26, 36, 34],
    bankLip: [82, 92, 84],
    wallDark: [40, 48, 44],
    wallMid: [58, 68, 62],
    foam: [92, 134, 134],
    shallow: [50, 94, 98],
    mid: [36, 72, 78],
    deep: [24, 52, 58]
  },
  ashen: {
    bankOuter: [26, 20, 18],
    bankLip: [76, 62, 56],
    wallDark: [40, 32, 28],
    wallMid: [56, 46, 40],
    foam: [108, 114, 116],
    shallow: [66, 78, 86],
    mid: [46, 58, 66],
    deep: [32, 42, 50]
  }
};

function getPixelPondCanvas(biome: BiomeId, radius: number, variant: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const rBucket = Math.max(18, Math.round(radius / 4) * 4);
  const v = ((Math.floor(variant) % 8) + 8) % 8;
  const key = `${biome}:${rBucket}:${v}`;
  const cached = pondCanvasCache.get(key);
  if (cached) return cached;

  const halfW = Math.max(22, Math.round(rBucket * 0.68));
  const halfH = Math.max(16, Math.round(halfW * GROUND_TILT));
  const pad = 7;
  const cw = (halfW + pad) * 2;
  const ch = (halfH + pad) * 2;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d');
  if (!g) return null;

  const theme = POND_THEMES[biome] ?? POND_THEMES.woodland;
  const imgData = g.createImageData(cw, ch);
  const d = imgData.data;
  const cx = cw * 0.5;
  const cy = ch * 0.5;
  const p1 = v * 1.15;
  const p2 = v * 2.35 + 0.8;
  const p3 = v * 0.72 + 1.9;

  const shoreRadius = (ang: number) =>
    1.0 +
    0.11 * Math.sin(ang * 2 + p1) +
    0.08 * Math.cos(ang * 3 + p2) +
    0.05 * Math.sin(ang * 5 + p3);

  const setPx = (x: number, y: number, rgb: readonly [number, number, number], a = 255) => {
    if (x < 0 || x >= cw || y < 0 || y >= ch) return;
    const i = (y * cw + x) * 4;
    d[i] = rgb[0];
    d[i + 1] = rgb[1];
    d[i + 2] = rgb[2];
    d[i + 3] = a;
  };

  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      const dx = (x - cx) / halfW;
      const dy = (y - cy) / halfH;
      const ang = Math.atan2(dy, dx);
      const norm = Math.sqrt(dx * dx + dy * dy) / shoreRadius(ang);

      if (norm > 1.16) continue;
      if (norm > 1.07) {
        // Outer damp dark turf shadow rim
        setPx(x, y, theme.bankOuter, 175);
      } else if (norm > 0.96) {
        // Earthy/mossy shoreline lip blended with sparse moss flecks
        const mossFleck =
          (biome === 'woodland' || biome === 'fen' || biome === 'ruins') &&
          ((x * 17 + y * 31 + v * 13) % 11) < 3;
        setPx(x, y, mossFleck ? [54, 78, 48] : theme.bankLip, 255);
      } else {
        // Recessed vertical inner bank wall along the top/north shoreline
        const dyWater = (y - cy - 2.6) / (halfH * 0.96);
        const angW = Math.atan2(dyWater, dx);
        const waterNorm = Math.sqrt(dx * dx + dyWater * dyWater) / shoreRadius(angW);
        if (waterNorm > 0.94 && y < cy + halfH * 0.25) {
          setPx(x, y, (x + y) % 5 === 0 ? theme.wallMid : theme.wallDark, 255);
        } else if (norm > 0.89) {
          // Pale shoreline foam rim
          setPx(x, y, theme.foam, 255);
        } else {
          // 3 calm Bayer-dithered pixel-art depth bands
          const bayer = POND_BAYER_4X4[(y & 3) * 4 + (x & 3)] - 0.5;
          const depth = waterNorm + bayer * 0.14;
          if (depth < 0.45) {
            setPx(x, y, theme.deep, 255);
          } else if (depth < 0.72) {
            setPx(x, y, theme.mid, 255);
          } else {
            setPx(x, y, theme.shallow, 255);
          }
        }
      }
    }
  }
  g.putImageData(imgData, 0, 0);

  // Baked pixel-art details
  if (biome === 'woodland' || biome === 'fen') {
    const pads = 2 + (v % 2);
    for (let i = 0; i < pads; i++) {
      const a = v * 1.4 + i * 2.2 + 0.4;
      const px = Math.round(cx + Math.cos(a) * halfW * 0.48);
      const py = Math.round(cy + Math.sin(a) * halfH * 0.46 + 1);
      g.fillStyle = '#244a32';
      g.fillRect(px - 2, py + 1, 5, 2);
      g.fillStyle = '#3f7648';
      g.fillRect(px - 2, py - 1, 5, 3);
      g.fillRect(px - 1, py - 2, 3, 1);
      // Notch cutout
      g.fillStyle = '#264c59';
      g.fillRect(px + 2, py, 1, 1);
      if (i === 0) {
        // Tiny lotus blossom pixel
        g.fillStyle = '#e8c4c8';
        g.fillRect(px, py - 1, 2, 1);
        g.fillStyle = '#f5e898';
        g.fillRect(px, py - 1, 1, 1);
      }
    }
    // Crisp shoreline reeds
    for (let i = 0; i < 3; i++) {
      const a = v * 0.8 + 2.4 + i * 0.35;
      const rxp = Math.round(cx + Math.cos(a) * halfW * 0.98);
      const ryp = Math.round(cy + Math.sin(a) * halfH * 0.98);
      g.fillStyle = '#243d2a';
      g.fillRect(rxp, ryp - 5, 1, 6);
      g.fillStyle = '#537d4b';
      g.fillRect(rxp, ryp - 5, 1, 2);
    }
  } else if (biome === 'ruins' || biome === 'highlands') {
    for (let i = 0; i < 3; i++) {
      const a = v * 1.3 + i * 2.0;
      const sx = Math.round(cx + Math.cos(a) * halfW * 0.95);
      const sy = Math.round(cy + Math.sin(a) * halfH * 0.95);
      g.fillStyle = '#2c3434';
      g.fillRect(sx - 2, sy, 5, 3);
      g.fillStyle = '#626f6c';
      g.fillRect(sx - 2, sy - 1, 4, 3);
      g.fillStyle = '#85928e';
      g.fillRect(sx - 2, sy - 1, 3, 1);
    }
  }

  pondCanvasCache.set(key, c);
  return c;
}

export function drawPond(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  obs: Obstacle,
  zoom: number,
  palette: BiomePalette,
  time: number,
  biome: BiomeId = 'woodland'
): void {
  const rx = obs.radius * 1.12 * zoom;
  const ry = rx * GROUND_TILT;
  const shapeSeed = (Math.abs(Math.round(obs.x * 7 + obs.y * 13)) + obs.variant) % 8;
  const cached = getPixelPondCanvas(biome, obs.radius, shapeSeed);

  ctx.save();
  if (cached) {
    const drawW = rx * 2.38;
    const drawH = drawW * (cached.height / cached.width);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cached, Math.round(sx - drawW * 0.5), Math.round(sy - drawH * 0.5), Math.round(drawW), Math.round(drawH));
  } else {
    ctx.fillStyle = palette.pondRim;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx * 1.08, ry * 1.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.pond;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Crisp pixel-stepped animated water shimmer bars (no smooth vector circles)
  const pxUnit = Math.max(1.5, Math.round(2.2 * zoom));
  for (let i = 0; i < 3; i++) {
    const phase = (time * 0.55 + obs.variant * 0.37 + i * 0.33) % 1;
    const alpha = Math.sin(phase * Math.PI) * 0.42;
    if (alpha < 0.05) continue;
    const ox = (i - 1) * rx * 0.34 + Math.sin(time * 0.9 + i * 2) * 3 * zoom;
    const oy = (i === 1 ? -0.18 : 0.14) * ry;
    const bw = (i === 1 ? 5 : 3.5) * pxUnit;
    ctx.fillStyle = `rgba(182, 224, 232, ${alpha.toFixed(3)})`;
    ctx.fillRect(Math.round(sx + ox - bw * 0.5), Math.round(sy + oy), Math.round(bw), Math.round(pxUnit));
  }

  ctx.restore();
}

export function drawObstacle25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  obs: Obstacle,
  zoom: number,
  palette: BiomePalette,
  alpha = 1,
  biomeId?: BiomeId,
  assets: AssetManager = assetManager
): void {
  const obsSpec = assets.resolveObstacleSprite(biomeId, obs.kind, obs.variant);
  const scaleVar = 0.94 + (((obs.variant % 3) + 3) % 3) * 0.06;
  if (
    assets.drawSprite25D(ctx, obsSpec, sx, sy, obs.height * zoom * 1.14 * scaleVar, obs.variant % 2 === 1, {
      alpha
    })
  ) {
    return;
  }
  const r = obs.radius * zoom;
  const h = obs.height * zoom;
  ctx.save();
  if (alpha < 1) ctx.globalAlpha = alpha;

  if (obs.kind === 'tree') {
    // Trunk
    const tw = r * 0.44;
    const th = h * 0.48;
    ctx.fillStyle = '#5c3c24';
    ctx.fillRect(sx - tw * 0.5, sy - th, tw, th);
    ctx.fillStyle = '#402817';
    ctx.fillRect(sx, sy - th, tw * 0.5, th);

    // Tiered 2.5D foliage puffs
    const tiers = obs.variant === 0 ? 3 : 2;
    for (let t = 0; t < tiers; t++) {
      const frac = t / tiers;
      const tierY = sy - th - frac * h * 0.42;
      const tierRx = r * (1.58 - frac * 0.36);
      const tierRy = tierRx * 0.68;
      ctx.fillStyle = t === tiers - 1 ? palette.treeTop : t === 0 ? palette.treeDark : palette.treeMid;
      ctx.beginPath();
      ctx.ellipse(sx, tierY, tierRx, tierRy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(18, 28, 16, 0.35)';
      ctx.lineWidth = Math.max(1, 1.4 * zoom);
      ctx.stroke();
    }
    // Sunlit crown highlight
    ctx.fillStyle = 'rgba(225, 245, 190, 0.16)';
    ctx.beginPath();
    ctx.ellipse(sx - r * 0.28, sy - th - h * 0.48, r * 0.55, r * 0.32, -0.3, 0, Math.PI * 2);
    ctx.fill();
  } else if (obs.kind === 'rock') {
    // Front extruded face
    ctx.fillStyle = palette.rockSide;
    ctx.beginPath();
    ctx.moveTo(sx - r, sy - r * 0.1);
    ctx.lineTo(sx - r * 0.85, sy - h * 0.72);
    ctx.lineTo(sx + r * 0.82, sy - h * 0.64);
    ctx.lineTo(sx + r, sy - r * 0.08);
    ctx.closePath();
    ctx.fill();

    // Angled top slab
    ctx.fillStyle = palette.rockTop;
    ctx.beginPath();
    ctx.ellipse(sx - r * 0.05, sy - h * 0.68, r * 0.88, r * 0.48, -0.06, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 22, 26, 0.45)';
    ctx.lineWidth = Math.max(1, 1.5 * zoom);
    ctx.stroke();
  } else if (obs.kind === 'pillar') {
    const w = r * 1.15;
    // Vertical stone column
    ctx.fillStyle = palette.rockSide;
    ctx.fillRect(sx - w * 0.5, sy - h, w, h);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(sx - w * 0.5, sy - h, w * 0.32, h);
    // Top cap
    ctx.fillStyle = palette.rockTop;
    ctx.beginPath();
    ctx.ellipse(sx, sy - h, w * 0.56, w * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 20, 24, 0.5)';
    ctx.lineWidth = Math.max(1, 1.3 * zoom);
    ctx.stroke();
  } else if (obs.kind === 'ruin_wall') {
    const w = r * 1.9;
    const d = r * 0.56;
    // Front face
    ctx.fillStyle = palette.rockSide;
    ctx.fillRect(sx - w * 0.5, sy - h, w, h);
    ctx.strokeStyle = 'rgba(20, 20, 24, 0.4)';
    ctx.lineWidth = Math.max(1, 1.3 * zoom);
    ctx.strokeRect(sx - w * 0.5, sy - h, w, h);
    // Top face
    ctx.fillStyle = palette.rockTop;
    ctx.fillRect(sx - w * 0.5, sy - h - d, w, d);
    ctx.strokeRect(sx - w * 0.5, sy - h - d, w, d);
  }

  // Root obstacle in soil with subtle base grass/moss tufts
  if (obs.kind !== 'pond') {
    const u = Math.max(1.5, Math.round(2.4 * zoom));
    ctx.fillStyle = palette.treeDark;
    ctx.fillRect(Math.round(sx - r * 0.72), Math.round(sy - u), u, u * 2);
    ctx.fillRect(Math.round(sx + r * 0.52), Math.round(sy - u * 0.5), u, u * 1.5);
    ctx.fillStyle = palette.treeMid;
    ctx.fillRect(Math.round(sx - r * 0.72), Math.round(sy - u), u, u);
  }

  ctx.restore();
}

export function drawCampStructure25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  st: CampStructure,
  camp: CampState,
  zoom: number,
  time: number,
  assets: AssetManager = assetManager
): void {
  ctx.save();
  if (st.kind === 'campfire') {
    const r = st.radius * zoom;
    // Camp HP ground arc (subtle thin ring at full HP so Day camp feels warm & uncluttered)
    const hpRatio = Math.max(0, camp.hp / camp.maxHp);
    const ringR = (camp.radius + 26) * zoom;
    if (hpRatio < 0.999) {
      ctx.strokeStyle = 'rgba(15, 20, 28, 0.55)';
      ctx.lineWidth = Math.max(2.5, 4.5 * zoom);
      ctx.beginPath();
      ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = hpRatio > 0.5 ? '#6ee787' : hpRatio > 0.25 ? '#ffd166' : '#ff6b6b';
      ctx.beginPath();
      ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, -Math.PI * 0.5, -Math.PI * 0.5 + hpRatio * Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(255, 224, 150, 0.16)';
      ctx.lineWidth = Math.max(1, 1.5 * zoom);
      ctx.beginPath();
      ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (camp.shield > 0) {
      const shRatio = Math.min(1, camp.shield / Math.max(1, Math.max(60, camp.upgrades.palisade * 35)));
      const shR = ringR + 8 * zoom;
      ctx.save();
      ctx.strokeStyle = 'rgba(120, 206, 255, 0.58)';
      ctx.lineWidth = Math.max(1.5, 2.2 * zoom);
      ctx.setLineDash([7 * zoom, 5 * zoom]);
      ctx.beginPath();
      ctx.ellipse(sx, sy, shR, shR * GROUND_TILT, 0, -Math.PI * 0.5, -Math.PI * 0.5 + shRatio * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Hearth healing aura ground ring when upgraded
    if (camp.upgrades.hearth > 0) {
      const auraR = (165 + camp.upgrades.hearth * 22) * zoom;
      ctx.save();
      ctx.strokeStyle = `rgba(125, 240, 164, ${0.18 + Math.sin(time * 2.5) * 0.06})`;
      ctx.lineWidth = Math.max(1.5, 2 * zoom);
      ctx.setLineDash([7 * zoom, 7 * zoom]);
      ctx.beginPath();
      ctx.ellipse(sx, sy, auraR, auraR * GROUND_TILT, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Warm ground light pool beneath campfire
    const glow = getLanternGlowCanvas();
    if (glow) {
      const gw = (175 + camp.upgrades.hearth * 22) * zoom;
      const gh = gw * GROUND_TILT;
      ctx.save();
      ctx.globalAlpha = 0.36 + Math.sin(time * 9) * 0.05;
      ctx.drawImage(glow, sx - gw * 0.5, sy - gh * 0.5, gw, gh);
      ctx.restore();
    }

    // Custom campfire sprite base (only draw procedural stone ring/logs when sprite is absent)
    const fireSpec = assets.resolveCampStructureSprite('campfire');
    const drewFireBase = assets.drawSprite25D(ctx, fireSpec, sx, sy + 8 * zoom, 58 * zoom, false, {
      animState: 'idle',
      animTime: time
    });
    if (!drewFireBase) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        ctx.fillStyle = camp.upgrades.hearth >= 3 ? '#949ea8' : i % 2 === 0 ? '#7d858c' : '#5e656b';
        ctx.beginPath();
        ctx.ellipse(
          sx + Math.cos(a) * r * 0.95,
          sy + Math.sin(a) * r * 0.95 * GROUND_TILT,
          7 * zoom,
          5 * zoom,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
      ctx.strokeStyle = '#5c391e';
      ctx.lineWidth = Math.max(3, 6 * zoom);
      ctx.beginPath();
      ctx.moveTo(sx - 14 * zoom, sy - 4 * zoom);
      ctx.lineTo(sx + 14 * zoom, sy + 6 * zoom);
      ctx.moveTo(sx + 14 * zoom, sy - 4 * zoom);
      ctx.lineTo(sx - 14 * zoom, sy + 6 * zoom);
      ctx.stroke();
    }

    // Crisp animated 5-color pixel-art flame flickering at ~10fps cadence
    const p = Math.max(2, Math.round((3.4 + camp.upgrades.hearth * 0.28) * zoom));
    const frame = Math.floor(time * 10) % 4;
    const fx = Math.round(sx);
    const fy = Math.round(sy + 1 * zoom);
    const sway = frame === 1 ? -1 : frame === 3 ? 1 : 0;
    const hAdd = frame === 2 ? 2 : frame === 1 ? 1 : 0;

    // Deep crimson outer base silhouette
    ctx.fillStyle = '#9e2614';
    ctx.fillRect(fx - p * 4, fy - p * 2, p * 8, p * 2);
    ctx.fillRect(fx - p * 3, fy - p * 5, p * 6, p * 3);

    // Outer rich orange-red tongues
    ctx.fillStyle = '#d44818';
    ctx.fillRect(fx - p * 4, fy - p * 3, p * 8, p * 2);
    ctx.fillRect(fx - p * 3, fy - p * 6, p * 6, p * 3);
    ctx.fillRect(fx - p * 2 + sway * p, fy - p * (8 + hAdd), p * 4, p * (2 + hAdd));
    ctx.fillRect(fx - p + sway * p, fy - p * (10 + hAdd), p * 2, p * 2);

    // Mid bright amber-orange flame
    ctx.fillStyle = '#f57c22';
    ctx.fillRect(fx - p * 3, fy - p * 3, p * 6, p * 3);
    ctx.fillRect(fx - p * 2, fy - p * 5, p * 4, p * 2);
    ctx.fillRect(fx - p + sway * p, fy - p * (8 + hAdd), p * 2, p * (3 + hAdd));

    // Inner golden yellow flame
    ctx.fillStyle = '#ffc93c';
    ctx.fillRect(fx - p * 2, fy - p * 2, p * 4, p * 2);
    ctx.fillRect(fx - p, fy - p * 5, p * 2, p * 3);

    // Hot white-yellow core
    ctx.fillStyle = camp.upgrades.hearth >= 3 ? '#ffffff' : '#fff6b8';
    ctx.fillRect(fx - p, fy - p * 2, p * 2, p * 2);

    // 6 rising pixel warm ember sparks
    for (let s = 0; s < 6; s++) {
      const sp = (time * (0.72 + (s % 2) * 0.24) + s * 0.17) % 1;
      const ex = Math.round(fx + Math.sin(time * 3.5 + s * 1.9) * p * 4.4);
      const ey = Math.round(fy - p * 6 - sp * p * 14);
      ctx.fillStyle = sp > 0.68 ? '#f06e22' : sp > 0.35 ? '#ffc93c' : '#fff0a8';
      ctx.globalAlpha = 1 - sp;
      const sz = Math.max(2, Math.round(p * 0.65));
      ctx.fillRect(ex, ey, sz, sz);
    }
    ctx.globalAlpha = 1;
  } else if (st.kind === 'tent') {
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('tent'), sx, sy + 6 * zoom, 92 * zoom, false)) {
      ctx.restore();
      return;
    }
    const w = 68 * zoom;
    const h = 56 * zoom;
    // Side depth
    ctx.fillStyle = '#8b4a33';
    ctx.beginPath();
    ctx.moveTo(sx, sy - h);
    ctx.lineTo(sx + w * 0.72, sy - h * 0.78);
    ctx.lineTo(sx + w * 0.9, sy - 6 * zoom);
    ctx.lineTo(sx + w * 0.45, sy + 4 * zoom);
    ctx.closePath();
    ctx.fill();
    // Front A-frame
    ctx.fillStyle = '#c8734d';
    ctx.beginPath();
    ctx.moveTo(sx - w * 0.55, sy + 4 * zoom);
    ctx.lineTo(sx, sy - h);
    ctx.lineTo(sx + w * 0.48, sy + 4 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(20, 15, 12, 0.5)';
    ctx.lineWidth = Math.max(1, 1.8 * zoom);
    ctx.stroke();
    // Tent doorway
    ctx.fillStyle = '#241815';
    ctx.beginPath();
    ctx.moveTo(sx - 12 * zoom, sy + 4 * zoom);
    ctx.lineTo(sx, sy - 28 * zoom);
    ctx.lineTo(sx + 10 * zoom, sy + 4 * zoom);
    ctx.closePath();
    ctx.fill();
  } else if (st.kind === 'crates') {
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('crates'), sx, sy, 58 * zoom, false)) {
      ctx.restore();
      return;
    }
    const s = 26 * zoom;
    // Box front
    ctx.fillStyle = '#8c6137';
    ctx.fillRect(sx - s, sy - s, s * 1.4, s);
    // Box top
    ctx.fillStyle = '#b58450';
    ctx.fillRect(sx - s, sy - s - s * 0.5, s * 1.4, s * 0.5);
    ctx.strokeStyle = '#3d2814';
    ctx.lineWidth = Math.max(1, 1.5 * zoom);
    ctx.strokeRect(sx - s, sy - s, s * 1.4, s);
    ctx.strokeRect(sx - s, sy - s - s * 0.5, s * 1.4, s * 0.5);
    // Smaller crate beside it
    const s2 = 18 * zoom;
    ctx.fillStyle = '#734f2d';
    ctx.fillRect(sx + 8 * zoom, sy - s2, s2, s2);
    ctx.fillStyle = '#9e7042';
    ctx.fillRect(sx + 8 * zoom, sy - s2 - s2 * 0.45, s2, s2 * 0.45);
    ctx.strokeRect(sx + 8 * zoom, sy - s2, s2, s2);
  } else if (st.kind === 'banner') {
    if (
      assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('banner'), sx, sy, 94 * zoom, false, {
        rotation: Math.sin(time * 2.6) * 0.03
      })
    ) {
      ctx.restore();
      return;
    }
    const h = st.height * zoom;
    ctx.strokeStyle = '#5c4128';
    ctx.lineWidth = Math.max(2, 4 * zoom);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, sy - h);
    ctx.stroke();

    const wave = Math.sin(time * 4) * 5 * zoom;
    ctx.fillStyle = '#e6b84c';
    ctx.beginPath();
    ctx.moveTo(sx, sy - h + 4 * zoom);
    ctx.lineTo(sx + 34 * zoom, sy - h + 14 * zoom + wave);
    ctx.lineTo(sx, sy - h + 28 * zoom);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#5e4211';
    ctx.lineWidth = Math.max(1, 1.4 * zoom);
    ctx.stroke();
  } else if (st.kind === 'lantern') {
    const glow = getLanternGlowCanvas();
    if (glow) {
      const gw = 76 * zoom;
      const gh = gw * GROUND_TILT;
      ctx.save();
      ctx.globalAlpha = 0.30;
      ctx.drawImage(glow, sx - gw * 0.5, sy - gh * 0.5, gw, gh);
      ctx.restore();
    }
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('lantern'), sx, sy, 64 * zoom, false)) {
      if (glow) {
        const pulse = 1 + Math.sin(time * 6 + st.x) * 0.08;
        const r = 28 * pulse * zoom;
        ctx.globalAlpha = 0.42;
        ctx.drawImage(glow, sx + 4 * zoom - r, sy - 38 * zoom - r, r * 2, r * 2);
      }
      ctx.restore();
      return;
    }
    const h = st.height * zoom;
    ctx.strokeStyle = '#473a32';
    ctx.lineWidth = Math.max(2, 3.5 * zoom);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(sx, sy - h);
    ctx.lineTo(sx + 10 * zoom, sy - h + 2 * zoom);
    ctx.stroke();

    const lx = sx + 10 * zoom;
    const ly = sy - h + 10 * zoom;
    const glowR = 16 * zoom;
    const glowCanvas = getLanternGlowCanvas();
    if (glowCanvas) {
      ctx.drawImage(glowCanvas, lx - glowR, ly - glowR, glowR * 2, glowR * 2);
    } else {
      ctx.fillStyle = 'rgba(255, 200, 90, 0.35)';
      ctx.beginPath();
      ctx.arc(lx, ly, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = '#ffe58f';
    ctx.beginPath();
    ctx.arc(lx, ly, 4.8 * zoom, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.kind === 'palisade') {
    const lv = camp.upgrades.palisade;
    const targetH = (56 + lv * 2) * zoom;
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('palisade'), sx, sy, targetH, false)) {
      if (lv >= 2) {
        // Subtle bastion corner iron/gold brace + small flickering torch top
        ctx.fillStyle = lv >= 4 ? '#d4a63f' : '#808b94';
        ctx.fillRect(Math.round(sx - 18 * zoom), Math.round(sy - targetH * 0.48), Math.round(36 * zoom), Math.max(2, Math.round(4 * zoom)));
        const tp = Math.max(2, Math.round(2.4 * zoom));
        const flick = Math.floor(time * 10 + st.x) % 2;
        ctx.fillStyle = '#f06e22';
        ctx.fillRect(Math.round(sx - tp), Math.round(sy - targetH - tp * (2 + flick)), tp * 2, tp * (2 + flick));
        ctx.fillStyle = '#ffd466';
        ctx.fillRect(Math.round(sx - tp * 0.5), Math.round(sy - targetH - tp * 1.5), tp, tp);
      }
      ctx.restore();
      return;
    }
    const postCount = 5;
    const span = 52 * zoom;
    const postH = (32 + lv * 3.5) * zoom;
    const postW = (9 + (lv >= 3 ? 2 : 0)) * zoom;

    for (let i = 0; i < postCount; i++) {
      const px = sx - span * 0.5 + (i / (postCount - 1)) * span;
      const py = sy + (Math.abs(i - 2) * 3 - 4) * zoom;
      ctx.fillStyle = i % 2 === 0 ? '#7a5230' : '#634124';
      ctx.beginPath();
      ctx.moveTo(px - postW * 0.5, py);
      ctx.lineTo(px - postW * 0.46, py - postH * 0.78);
      ctx.lineTo(px, py - postH);
      ctx.lineTo(px + postW * 0.46, py - postH * 0.78);
      ctx.lineTo(px + postW * 0.5, py);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = lv >= 5 ? '#f2c94c' : '#2e1d0f';
      ctx.lineWidth = Math.max(1, 1.4 * zoom);
      ctx.stroke();
    }

    // Iron / stone cross-brace at Lv 3+
    if (lv >= 3) {
      ctx.fillStyle = lv >= 5 ? '#d4a63f' : '#858d99';
      ctx.fillRect(sx - span * 0.54, sy - postH * 0.52, span * 1.08, 6 * zoom);
      ctx.fillRect(sx - span * 0.54, sy - postH * 0.24, span * 1.08, 5 * zoom);
    }
  } else if (st.kind === 'watchtower') {
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('watchtower'), sx, sy, 104 * zoom, false)) {
      // Flickering pixel-art brazier flame atop watchtower bowl
      const tp = Math.max(2, Math.round(2.5 * zoom));
      const flick = Math.floor(time * 10 + st.x) % 3;
      const bx = Math.round(sx);
      const by = Math.round(sy - 95 * zoom);
      ctx.fillStyle = '#c93b18';
      ctx.fillRect(bx - tp * 2, by - tp * 2, tp * 4, tp * 2);
      ctx.fillStyle = '#f06e22';
      ctx.fillRect(bx - tp, by - tp * (3 + (flick === 1 ? 1 : 0)), tp * 2, tp * (2 + (flick === 1 ? 1 : 0)));
      ctx.fillStyle = '#ffe278';
      ctx.fillRect(bx - tp * 0.5, by - tp * 2, tp, tp);
      ctx.restore();
      return;
    }
    const lv = camp.upgrades.watchtower;
    const h = st.height * zoom;
    const baseW = 30 * zoom;
    const topW = 24 * zoom;

    // Optional stone footing at Lv 4+
    if (lv >= 4) {
      ctx.fillStyle = '#6c757d';
      ctx.beginPath();
      ctx.ellipse(sx, sy, baseW * 0.72, baseW * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // 4 tapered wooden support legs
    ctx.strokeStyle = '#5c3c22';
    ctx.lineWidth = Math.max(2.5, 4.5 * zoom);
    ctx.beginPath();
    ctx.moveTo(sx - baseW * 0.55, sy);
    ctx.lineTo(sx - topW * 0.5, sy - h * 0.76);
    ctx.moveTo(sx + baseW * 0.55, sy);
    ctx.lineTo(sx + topW * 0.5, sy - h * 0.76);
    ctx.moveTo(sx - baseW * 0.25, sy + 4 * zoom);
    ctx.lineTo(sx - topW * 0.25, sy - h * 0.72);
    ctx.moveTo(sx + baseW * 0.25, sy + 4 * zoom);
    ctx.lineTo(sx + topW * 0.25, sy - h * 0.72);
    ctx.stroke();

    // Cross-brace X
    ctx.lineWidth = Math.max(1.5, 2.2 * zoom);
    ctx.beginPath();
    ctx.moveTo(sx - baseW * 0.45, sy - h * 0.18);
    ctx.lineTo(sx + topW * 0.42, sy - h * 0.62);
    ctx.moveTo(sx + baseW * 0.45, sy - h * 0.18);
    ctx.lineTo(sx - topW * 0.42, sy - h * 0.62);
    ctx.stroke();

    // Elevated lookout platform
    const deckY = sy - h * 0.78;
    ctx.fillStyle = '#a67444';
    ctx.fillRect(sx - topW * 0.75, deckY - 12 * zoom, topW * 1.5, 14 * zoom);
    ctx.strokeStyle = '#382411';
    ctx.lineWidth = Math.max(1, 1.5 * zoom);
    ctx.strokeRect(sx - topW * 0.75, deckY - 12 * zoom, topW * 1.5, 14 * zoom);

    // Pitched roof at Lv 3+
    if (lv >= 3) {
      ctx.fillStyle = lv >= 5 ? '#c48f2e' : '#8f4733';
      ctx.beginPath();
      ctx.moveTo(sx - topW * 0.92, deckY - 18 * zoom);
      ctx.lineTo(sx, deckY - 38 * zoom);
      ctx.lineTo(sx + topW * 0.92, deckY - 18 * zoom);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Active turret brazier flame
    const flick = Math.sin(time * 11 + st.x) * 2.5 * zoom;
    ctx.fillStyle = '#ff9d2e';
    ctx.beginPath();
    ctx.arc(sx, deckY - 14 * zoom, 7.5 * zoom + flick * 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0a8';
    ctx.beginPath();
    ctx.arc(sx, deckY - 15 * zoom, 4 * zoom, 0, Math.PI * 2);
    ctx.fill();
  } else if (st.kind === 'totem') {
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('totem'), sx, sy, 88 * zoom, false)) {
      // Floating elemental rune glow motes around the spirit monolith
      const glowCols = ['#58d6c8', '#ffc93c', '#a8fff2'];
      for (let m = 0; m < 3; m++) {
        const a = time * 2.2 + (m * Math.PI * 2) / 3;
        const mx = Math.round(sx + Math.cos(a) * 16 * zoom);
        const my = Math.round(sy - 46 * zoom + Math.sin(a) * 8 * zoom + Math.sin(time * 3 + m) * 4 * zoom);
        ctx.fillStyle = glowCols[m];
        ctx.globalAlpha = 0.72;
        ctx.fillRect(mx - 2, my - 2, Math.max(2, Math.round(3 * zoom)), Math.max(2, Math.round(3 * zoom)));
      }
      ctx.globalAlpha = 1;
      ctx.restore();
      return;
    }
    const lv = camp.upgrades.totem;
    const h = st.height * zoom;
    const w = 18 * zoom;

    // Carved pillar
    ctx.fillStyle = '#6b4f3a';
    ctx.fillRect(sx - w * 0.5, sy - h, w, h);
    ctx.strokeStyle = '#2a1d14';
    ctx.lineWidth = Math.max(1, 1.6 * zoom);
    ctx.strokeRect(sx - w * 0.5, sy - h, w, h);

    // One glowing elemental band per Totem upgrade level
    const bandColors = ['#ef6c3f', '#3f9be8', '#57b85f', '#f2c938', '#ffe885'];
    for (let i = 0; i < Math.min(5, lv); i++) {
      const by = sy - 14 * zoom - i * 10 * zoom;
      ctx.fillStyle = bandColors[i];
      ctx.fillRect(sx - w * 0.62, by - 3 * zoom, w * 1.24, 5.5 * zoom);
    }

    // Floating crystal crown at Lv 4-5
    if (lv >= 4) {
      const bob = Math.sin(time * 4) * 3.5 * zoom;
      const cy = sy - h - 14 * zoom + bob;
      ctx.fillStyle = lv >= 5 ? '#ffe885' : '#9ad8ff';
      ctx.beginPath();
      ctx.moveTo(sx, cy - 11 * zoom);
      ctx.lineTo(sx + 8 * zoom, cy);
      ctx.lineTo(sx, cy + 10 * zoom);
      ctx.lineTo(sx - 8 * zoom, cy);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

export function drawCampWallSegment25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  seg: CampWallSegment,
  palisadeLevel: number,
  zoom: number,
  time: number,
  assets: AssetManager = assetManager
): void {
  const targetH = (42 + palisadeLevel * 2) * zoom;
  ctx.save();
  const drew = assets.drawSprite25D(
    ctx,
    assets.resolveCampStructureSprite('palisade'),
    sx,
    sy,
    targetH,
    seg.x < 0
  );
  if (!drew) {
    const w = 22 * zoom;
    ctx.fillStyle = '#5a3b22';
    ctx.fillRect(sx - w * 0.5, sy - targetH, w, targetH);
    ctx.fillStyle = '#805736';
    ctx.fillRect(sx - w * 0.5, sy - targetH, w * 0.4, targetH);
  }
  if (seg.hasTorch) {
    const tp = Math.max(2, Math.round(2.2 * zoom));
    const flick = Math.floor(time * 10 + seg.x) % 2;
    const tx = Math.round(sx);
    const ty = Math.round(sy - targetH * 0.88);
    const glow = getLanternGlowCanvas();
    if (glow) {
      const r = 18 * zoom;
      ctx.globalAlpha = 0.28;
      ctx.drawImage(glow, tx - r, ty - r, r * 2, r * 2);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = '#c93b18';
    ctx.fillRect(tx - tp, ty - tp * 2, tp * 2, tp * 2);
    ctx.fillStyle = '#ffd466';
    ctx.fillRect(tx - tp * 0.5, ty - tp * (2 + flick), tp, tp);
  }
  ctx.restore();
}

export function drawShrine25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  shrine: Shrine,
  zoom: number,
  time: number,
  assets: AssetManager = assetManager
): void {
  const meta = getElementMeta(shrine.element);
  const ringR = (shrine.radius + 16) * zoom;
  ctx.save();

  // Soft elemental ground aura
  const glow = getLanternGlowCanvas();
  if (glow && !shrine.captured) {
    const gr = ringR * 1.15;
    ctx.save();
    ctx.globalAlpha = 0.16 + Math.sin(time * 2.8 + shrine.x) * 0.05;
    ctx.drawImage(glow, sx - gr, sy - gr * GROUND_TILT, gr * 2, gr * 2 * GROUND_TILT);
    ctx.restore();
  }

  // Stylized dashed mystic rune capture ring on ground
  ctx.save();
  ctx.strokeStyle = shrine.captured ? meta.light : meta.color;
  ctx.globalAlpha = shrine.captured ? 0.55 : 0.42 + Math.sin(time * 2.6 + shrine.y) * 0.12;
  ctx.lineWidth = Math.max(1.5, 2.2 * zoom);
  ctx.setLineDash([6 * zoom, 5 * zoom]);
  ctx.beginPath();
  ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  if (shrine.progress > 0 && !shrine.captured) {
    ctx.strokeStyle = meta.light;
    ctx.lineWidth = Math.max(3, 5 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, -Math.PI * 0.5, -Math.PI * 0.5 + shrine.progress * Math.PI * 2);
    ctx.stroke();
  }

  if (
    assets.drawSprite25D(
      ctx,
      assets.resolveShrineSprite(shrine.element),
      sx,
      sy,
      70 * zoom,
      false,
      { alpha: shrine.captured ? 0.65 : 1, animState: 'idle', animTime: time }
    )
  ) {
    if (!shrine.captured && glow) {
      const cr = (22 + Math.sin(time * 4.2 + shrine.x) * 3) * zoom;
      ctx.save();
      ctx.globalAlpha = 0.28;
      ctx.drawImage(glow, sx - cr, sy - 52 * zoom - cr, cr * 2, cr * 2);
      ctx.restore();
    }
    ctx.restore();
    return;
  }

  // Stone pedestal
  const w = 32 * zoom;
  const h = 28 * zoom;
  ctx.fillStyle = '#6f737d';
  ctx.fillRect(sx - w * 0.5, sy - h, w, h);
  ctx.fillStyle = '#9aa0ad';
  ctx.beginPath();
  ctx.ellipse(sx, sy - h, w * 0.55, w * 0.28, 0, 0, Math.PI * 2);
  ctx.fill();

  // Floating elemental crystal
  const bob = Math.sin(time * 3.5 + shrine.x * 0.01) * 5 * zoom;
  const cy = sy - h - 24 * zoom + bob;
  ctx.fillStyle = shrine.captured ? '#98a6b5' : meta.color;
  ctx.beginPath();
  ctx.moveTo(sx, cy - 15 * zoom);
  ctx.lineTo(sx + 10 * zoom, cy);
  ctx.lineTo(sx, cy + 14 * zoom);
  ctx.lineTo(sx - 10 * zoom, cy);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = shrine.captured ? '#dbe4ee' : meta.light;
  ctx.lineWidth = Math.max(1, 1.8 * zoom);
  ctx.stroke();

  ctx.restore();
}

export function drawPickup25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  p: Pickup,
  zoom: number,
  assets: AssetManager = assetManager
): void {
  const bob = Math.sin(p.bobPhase) * 4 * zoom;
  if (assets.drawSprite25D(ctx, assets.resolvePickupSprite(p.kind), sx, sy + bob, 28 * zoom, false)) {
    return;
  }
  const y = sy - 14 * zoom + bob;
  ctx.save();
  if (p.kind === 'timber') {
    ctx.fillStyle = '#a8703b';
    ctx.fillRect(sx - 12 * zoom, y - 6 * zoom, 24 * zoom, 12 * zoom);
    ctx.fillStyle = '#d9a468';
    ctx.beginPath();
    ctx.ellipse(sx - 12 * zoom, y, 4 * zoom, 6 * zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#402610';
    ctx.lineWidth = Math.max(1, 1.4 * zoom);
    ctx.strokeRect(sx - 12 * zoom, y - 6 * zoom, 24 * zoom, 12 * zoom);
  } else if (p.kind === 'berry') {
    ctx.fillStyle = '#48c774';
    ctx.beginPath();
    ctx.arc(sx, y, 10 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#a9f5bc';
    ctx.beginPath();
    ctx.arc(sx - 3 * zoom, y - 3 * zoom, 3 * zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#194d2b';
    ctx.lineWidth = Math.max(1, 1.4 * zoom);
    ctx.stroke();
  } else {
    ctx.fillStyle = '#f2c938';
    ctx.beginPath();
    ctx.moveTo(sx, y - 13 * zoom);
    ctx.lineTo(sx + 9 * zoom, y);
    ctx.lineTo(sx, y + 12 * zoom);
    ctx.lineTo(sx - 9 * zoom, y);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#665008';
    ctx.lineWidth = Math.max(1, 1.5 * zoom);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPortal(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  portal: SpawnPortal,
  zoom: number,
  time: number,
  colorBlindGlyphs = false
): void {
  const rx = 40 * zoom;
  const ry = rx * GROUND_TILT;
  const mainEl = portal.elements[0] ?? 'neutral';
  const meta = getElementMeta(mainEl);
  const color = meta.color;
  ctx.save();
  const pulse = 1 + Math.sin(time * 5 + portal.x) * (portal.active ? 0.12 : 0.04);

  // Outer energy glow halo
  const glow = getLanternGlowCanvas();
  if (glow && portal.active) {
    const gr = rx * 1.45 * pulse;
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.drawImage(glow, sx - gr, sy - gr * GROUND_TILT, gr * 2, gr * 2 * GROUND_TILT);
    ctx.restore();
  }

  // Deep swirling vortex layers
  ctx.fillStyle = portal.active ? 'rgba(14, 8, 26, 0.92)' : 'rgba(18, 16, 26, 0.45)';
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  if (portal.active) {
    ctx.save();
    ctx.strokeStyle = meta.light;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(1.5, 2.5 * zoom);
    ctx.setLineDash([7 * zoom, 5 * zoom]);
    ctx.lineDashOffset = -time * 24 * zoom;
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx * 0.68, ry * 0.68, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Orbiting pixel rune motes
    const moteSz = Math.max(2, Math.round(3 * zoom));
    for (let m = 0; m < 4; m++) {
      const a = time * 2.4 + (m * Math.PI) / 2;
      const mx = Math.round(sx + Math.cos(a) * rx * 0.96);
      const my = Math.round(sy + Math.sin(a) * ry * 0.96);
      ctx.fillStyle = m % 2 === 0 ? meta.light : color;
      ctx.fillRect(mx - moteSz * 0.5, my - moteSz * 0.5, moteSz, moteSz);
    }
  }

  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, (portal.active ? 4.2 : 2.5) * zoom);
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx * pulse, ry * pulse, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Element indicator pips
  for (let i = 0; i < portal.elements.length; i++) {
    const elMeta = getElementMeta(portal.elements[i]);
    const px = sx + (i - (portal.elements.length - 1) / 2) * (colorBlindGlyphs ? 22 : 18) * zoom;
    if (colorBlindGlyphs) {
      drawElementGlyphBadge(ctx, px, sy - 4 * zoom, Math.max(6, 7.5 * zoom), elMeta.color, elMeta.glyph, true);
    } else {
      ctx.fillStyle = elMeta.color;
      ctx.beginPath();
      ctx.arc(px, sy - 4 * zoom, 5.5 * zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#0e1117';
      ctx.lineWidth = Math.max(1, 1.2 * zoom);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawMicroHpBar(
  ctx: CanvasRenderingContext2D,
  sx: number,
  topY: number,
  width: number,
  ratio: number,
  fill: string,
  zoom: number
): void {
  const w = width * zoom;
  const h = Math.max(3, 4.5 * zoom);
  ctx.fillStyle = 'rgba(10, 12, 16, 0.72)';
  ctx.fillRect(sx - w * 0.5, topY - h - 4 * zoom, w, h);
  ctx.fillStyle = fill;
  ctx.fillRect(sx - w * 0.5 + 1, topY - h - 4 * zoom + 1, Math.max(0, (w - 2) * Math.max(0, Math.min(1, ratio))), h - 2);
}

export function drawPlayer25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  player: PlayerState,
  zoom: number,
  trainerId: TrainerId = 'ranger',
  assets: AssetManager = assetManager,
  time = 0,
  reducedMotion = false
): void {
  const r = player.radius * zoom;
  const h = player.height * zoom;
  const flip: 1 | -1 = Math.cos(player.facing) < -0.15 ? -1 : 1;
  const pose = computePlayerAnimPose(player, time, flip, reducedMotion);
  const trainerSpec = assets.resolveTrainerSprite(trainerId);
  const poseOffsetX = pose.offsetX * zoom;
  const poseOffsetY = pose.offsetY * zoom;

  ctx.save();
  // Cyan dash aura & translucent afterimage ghosts while dashing
  if (player.dashTimer > 0) {
    if (!reducedMotion) {
      const vMag = Math.hypot(player.vx, player.vy);
      const dirX = vMag > 0.01 ? player.vx / vMag : Math.cos(player.facing);
      const dirY = vMag > 0.01 ? player.vy / vMag : Math.sin(player.facing);
      const ghosts = [
        { step: 26, alpha: 0.17 },
        { step: 14, alpha: 0.34 }
      ];
      for (const ghost of ghosts) {
        const gx = sx - dirX * ghost.step * zoom;
        const gy = sy - dirY * GROUND_TILT * ghost.step * zoom;
        const drewGhost = assets.drawSprite25D(ctx, trainerSpec, gx, gy, h * 1.25, flip < 0, {
          scaleX: pose.scaleX,
          scaleY: pose.scaleY,
          rotation: pose.rotation,
          alpha: ghost.alpha,
          tintColor: '#8fd2ff',
          animState: pose.state,
          animTime: pose.animTime,
          animProgress: pose.animProgress
        });
        if (!drewGhost) {
          ctx.save();
          ctx.globalAlpha = ghost.alpha;
          ctx.fillStyle = '#8fd2ff';
          ctx.beginPath();
          ctx.ellipse(gx, gy - h * 0.45, r * 0.85, h * 0.46, pose.rotation, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }

    ctx.strokeStyle = 'rgba(143, 210, 255, 0.85)';
    ctx.lineWidth = Math.max(2, 3.5 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy - h * 0.45, r * 1.45, h * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.82;
  }
  const drewTrainer = assets.drawSprite25D(ctx, trainerSpec, sx, sy, h * 1.25, flip < 0, {
    scaleX: pose.scaleX,
    scaleY: pose.scaleY,
    rotation: pose.rotation,
    offsetX: poseOffsetX,
    offsetY: poseOffsetY,
    hitFlash: player.hitFlash > 0,
    animState: pose.state,
    animTime: pose.animTime,
    animProgress: pose.animProgress
  });
  if (!drewTrainer) {
    ctx.save();
    ctx.translate(sx + poseOffsetX, sy + poseOffsetY);
    ctx.rotate(pose.rotation);
    ctx.scale(pose.scaleX, pose.scaleY);
    ctx.translate(-sx, -sy);

    // Cloak / body upright trapezoid
    ctx.fillStyle = player.hitFlash > 0 ? '#ffffff' : '#335f8c';
    ctx.beginPath();
    ctx.moveTo(sx - r * 0.95, sy);
    ctx.lineTo(sx - r * 0.7, sy - h * 0.65);
    ctx.lineTo(sx + r * 0.7, sy - h * 0.65);
    ctx.lineTo(sx + r * 0.95, sy);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#121c29';
    ctx.lineWidth = Math.max(1, 2 * zoom);
    ctx.stroke();

    // Head
    const headY = sy - h * 0.82;
    ctx.fillStyle = player.hitFlash > 0 ? '#ffffff' : '#f2d0b1';
    ctx.beginPath();
    ctx.arc(sx, headY, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Trainer cap + visor
    ctx.fillStyle = player.hitFlash > 0 ? '#ffffff' : '#d64545';
    ctx.beginPath();
    ctx.arc(sx, headY - r * 0.12, r * 0.78, Math.PI, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(sx + (flip > 0 ? 0 : -r * 1.1), headY - r * 0.2, r * 1.1, r * 0.26);

    // Eye dot
    ctx.fillStyle = '#141820';
    ctx.beginPath();
    ctx.arc(sx + flip * r * 0.28, headY + r * 0.08, Math.max(1.5, 2 * zoom), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (player.hp < player.maxHp) {
    drawMicroHpBar(ctx, sx, sy - h - 8 * zoom, 36, player.hp / player.maxHp, '#5be382', zoom);
  }
  ctx.restore();
}

export function drawCompanion25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  comp: CompanionInstance,
  zoom: number,
  time: number,
  colorBlindGlyphs = false,
  assets: AssetManager = assetManager,
  reducedMotion = false
): void {
  const meta = getElementMeta(comp.element);
  const r = comp.radius * zoom;
  const h = comp.height * zoom;
  const flip: 1 | -1 = Math.cos(comp.facing) < -0.15 ? -1 : 1;
  const pose = computeCompanionAnimPose(comp, time, flip, reducedMotion);
  const poseOffsetX = pose.offsetX * zoom;
  const poseOffsetY = pose.offsetY * zoom;

  ctx.save();
  if (comp.fainted) ctx.globalAlpha = 0.45;

  // Tank role shield ground ring for clear silhouette readability
  if (comp.role === 'tank' && !comp.fainted) {
    ctx.strokeStyle = 'rgba(220, 232, 248, 0.48)';
    ctx.lineWidth = Math.max(1.5, 2.4 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 1.28, r * 1.28 * GROUND_TILT, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Daytime foraging dashed emerald-gold ring
  if (comp.gathering && !comp.fainted) {
    const pulse = reducedMotion ? 1 : 1 + Math.sin(time * 5.5) * 0.08;
    ctx.save();
    ctx.strokeStyle = '#8ff0a4';
    ctx.lineWidth = Math.max(1.6, 2.4 * zoom);
    ctx.setLineDash([5 * zoom, 4 * zoom]);
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 1.52 * pulse, r * 1.52 * pulse * GROUND_TILT, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Stage 2/3 ground aura ellipse
  if (comp.stage >= 2 && !comp.fainted) {
    ctx.strokeStyle = comp.stage === 3 ? '#ffe066' : meta.light;
    ctx.globalAlpha = comp.stage === 3 ? 0.65 : 0.35;
    ctx.lineWidth = Math.max(1.5, 2.2 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 1.45, r * 1.45 * GROUND_TILT, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  // Stage 3 floating halo / orbiting motes
  if (comp.stage === 3 && !comp.fainted) {
    for (let m = 0; m < 3; m++) {
      const a = time * 2.8 + (m * Math.PI * 2) / 3;
      const mx = sx + Math.cos(a) * r * 1.35;
      const my = sy - h * 0.55 + Math.sin(a) * r * 0.45;
      ctx.fillStyle = '#ffe885';
      ctx.beginPath();
      ctx.arc(mx, my, 3.2 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const drewComp = assets.drawSprite25D(
    ctx,
    assets.resolveCompanionSprite(comp.speciesId, comp.stage, comp.evolutionBranch),
    sx,
    sy,
    h * 1.32,
    flip < 0,
    {
      scaleX: pose.scaleX,
      scaleY: pose.scaleY,
      rotation: pose.rotation,
      offsetX: poseOffsetX,
      offsetY: poseOffsetY,
      hitFlash: comp.hitFlash > 0,
      animState: pose.state,
      animTime: pose.animTime,
      animProgress: pose.animProgress
    }
  );
  if (!drewComp) {
    ctx.save();
    ctx.translate(sx + poseOffsetX, sy + poseOffsetY);
    ctx.rotate(pose.rotation);
    ctx.scale(pose.scaleX, pose.scaleY);
    ctx.translate(-sx, -sy);

    const bodyFill = comp.hitFlash > 0 ? '#ffffff' : meta.color;
    ctx.fillStyle = bodyFill;
    ctx.strokeStyle = meta.dark;
    ctx.lineWidth = Math.max(1.2, 2 * zoom);

    // Ears / horns silhouette scaling with evolution stage
    const earScale = comp.stage === 3 ? 1.35 : comp.stage === 2 ? 1.15 : 0.88;
    ctx.beginPath();
    ctx.moveTo(sx - r * 0.6, sy - h * 0.65);
    ctx.lineTo(sx - r * 0.9 * earScale, sy - h * (0.98 + comp.stage * 0.08));
    ctx.lineTo(sx - r * 0.15, sy - h * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(sx + r * 0.6, sy - h * 0.65);
    ctx.lineTo(sx + r * 0.9 * earScale, sy - h * (0.98 + comp.stage * 0.08));
    ctx.lineTo(sx + r * 0.15, sy - h * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Main upright body capsule
    ctx.beginPath();
    ctx.ellipse(sx, sy - h * 0.45, r, h * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Belly highlight for 2.5D volume
    ctx.fillStyle = comp.hitFlash > 0 ? '#ffffff' : meta.light;
    ctx.beginPath();
    ctx.ellipse(sx - flip * r * 0.1, sy - h * 0.4, r * 0.52, h * 0.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Eyes
    ctx.fillStyle = comp.fainted ? '#2b2b2b' : '#11161f';
    ctx.beginPath();
    ctx.arc(sx + flip * r * 0.25, sy - h * 0.58, Math.max(1.6, 2.3 * zoom), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Level stars above head
  const starY = sy - h - (comp.stage === 3 ? 18 : 13) * zoom;
  ctx.fillStyle = '#ffe066';
  for (let s = 0; s < comp.stage; s++) {
    const ox = (s - (comp.stage - 1) / 2) * 8 * zoom;
    ctx.beginPath();
    ctx.arc(sx + ox, starY, 2.6 * zoom, 0, Math.PI * 2);
    ctx.fill();
  }

  // Foraging diamond pip above head when dispatched to gather
  if (comp.gathering && !comp.fainted) {
    const pipY = starY - 9 * zoom;
    const pipR = 4.2 * zoom;
    ctx.fillStyle = '#8ff0a4';
    ctx.strokeStyle = '#183822';
    ctx.lineWidth = Math.max(1, 1.4 * zoom);
    ctx.beginPath();
    ctx.moveTo(sx, pipY - pipR);
    ctx.lineTo(sx + pipR, pipY);
    ctx.lineTo(sx, pipY + pipR);
    ctx.lineTo(sx - pipR, pipY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (comp.fainted && comp.reviveTimer > 0) {
    drawMicroHpBar(ctx, sx, starY - 2 * zoom, 32, comp.reviveTimer / 1.8, '#9effa8', zoom);
  } else if (comp.hp < comp.maxHp) {
    drawMicroHpBar(ctx, sx, starY - 2 * zoom, 30, comp.hp / comp.maxHp, meta.light, zoom);
  }

  if (colorBlindGlyphs && !comp.fainted) {
    drawElementGlyphBadge(ctx, sx + r * 0.9, sy - h * 0.9, Math.max(5.5, 6.5 * zoom), meta.color, meta.glyph, true);
  }

  ctx.restore();
}

export function drawEnemy25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  e: EnemyInstance,
  zoom: number,
  colorBlindGlyphs = false,
  assets: AssetManager = assetManager,
  time = 0,
  reducedMotion = false
): void {
  const meta = getElementMeta(e.element);
  const def = getEnemyDef(e.archetype);
  const statusHint = getStatusRenderHint(e);
  const r = e.radius * zoom;
  const h = e.height * zoom;
  const flip: 1 | -1 = Math.cos(e.facing) < -0.15 ? -1 : 1;
  const pose = computeEnemyAnimPose(e, time, flip, reducedMotion);
  const poseOffsetX = pose.offsetX * zoom;
  const poseOffsetY = pose.offsetY * zoom;

  ctx.save();
  const drewEnemy = assets.drawSprite25D(
    ctx,
    assets.resolveEnemySprite(e.archetype),
    sx,
    sy,
    h * (e.isBoss ? 1.2 : 1.28),
    flip < 0,
    {
      scaleX: pose.scaleX,
      scaleY: pose.scaleY,
      rotation: pose.rotation,
      offsetX: poseOffsetX,
      offsetY: poseOffsetY,
      hitFlash: e.hitFlash > 0,
      tintColor: statusHint.tintColor,
      animState: pose.state,
      animTime: pose.animTime,
      animProgress: pose.animProgress
    }
  );

  if (drewEnemy && e.attackWindupTimer > 0) {
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = Math.max(2, 3 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy, r * 1.15, r * 1.15 * GROUND_TILT, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (!drewEnemy) {
    ctx.save();
    ctx.translate(sx + poseOffsetX, sy + poseOffsetY);
    ctx.rotate(pose.rotation);
    ctx.scale(pose.scaleX, pose.scaleY);
    ctx.translate(-sx, -sy);

    const baseFill =
      e.hitFlash > 0 ? '#ffffff' : (statusHint.tintColor ?? meta.dark);

    ctx.fillStyle = baseFill;
    ctx.strokeStyle = e.attackWindupTimer > 0 ? '#ffd166' : meta.color;
    ctx.lineWidth = Math.max(1.2, (e.isBoss ? 3 : e.attackWindupTimer > 0 ? 2.6 : 1.8) * zoom);

    if (def.visual.shape === 'wedge') {
      // Low spiky wedge silhouette
      ctx.beginPath();
      ctx.moveTo(sx - r, sy);
      ctx.lineTo(sx, sy - h);
      ctx.lineTo(sx + r, sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (def.visual.shape === 'brute') {
      // Bulky extruded torso + shoulder horns
      ctx.fillRect(sx - r * 0.85, sy - h, r * 1.7, h);
      ctx.strokeRect(sx - r * 0.85, sy - h, r * 1.7, h);
      ctx.fillStyle = e.hitFlash > 0 ? '#ffffff' : meta.color;
      ctx.beginPath();
      ctx.ellipse(sx, sy - h, r * 0.9, r * 0.42, 0, 0, Math.PI * 2);
      ctx.fill();
      if (def.visual.crown) {
        // Crown spikes
        ctx.fillStyle = '#ffe066';
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(sx + k * r * 0.45 - 6 * zoom, sy - h - 4 * zoom);
          ctx.lineTo(sx + k * r * 0.45, sy - h - 22 * zoom);
          ctx.lineTo(sx + k * r * 0.45 + 6 * zoom, sy - h - 4 * zoom);
          ctx.closePath();
          ctx.fill();
        }
      }
    } else if (def.visual.shape === 'sac') {
      // Bulbous glowing sac
      ctx.beginPath();
      ctx.ellipse(sx, sy - h * 0.52, r * 0.95, h * 0.52, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = meta.light;
      ctx.beginPath();
      ctx.arc(sx, sy - h * 0.52, r * 0.42, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Horned upright silhouette
      ctx.beginPath();
      ctx.roundRect(sx - r * 0.78, sy - h, r * 1.56, h, r * 0.45);
      ctx.fill();
      ctx.stroke();
      // Horns
      ctx.fillStyle = '#d8d4c8';
      ctx.beginPath();
      ctx.moveTo(sx - r * 0.55, sy - h + 4 * zoom);
      ctx.lineTo(sx - r * 0.95, sy - h - 10 * zoom);
      ctx.lineTo(sx - r * 0.25, sy - h + 2 * zoom);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(sx + r * 0.55, sy - h + 4 * zoom);
      ctx.lineTo(sx + r * 0.95, sy - h - 10 * zoom);
      ctx.lineTo(sx + r * 0.25, sy - h + 2 * zoom);
      ctx.fill();
    }

    // Angry eyes
    ctx.fillStyle = statusHint.eyeColor ?? '#ffecec';
    ctx.beginPath();
    ctx.arc(sx + flip * r * 0.28, sy - h * 0.62, Math.max(1.5, (e.isBoss ? 4.2 : 2.3) * zoom), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  if (e.hp < e.maxHp && !e.isBoss) {
    drawMicroHpBar(ctx, sx, sy - h - 6 * zoom, 28, e.hp / e.maxHp, '#ff6e6e', zoom);
  }
  if (e.shield > 0 && e.maxShield > 0 && !e.isBoss) {
    drawMicroHpBar(ctx, sx, sy - h - 11 * zoom, 28, e.shield / e.maxShield, '#6ec8ff', zoom);
  }
  if (e.affixes.length > 0 && !e.isBoss) {
    const pipY = sy - h - (e.shield > 0 ? 19 : 14) * zoom;
    for (let i = 0; i < e.affixes.length; i++) {
      const af = getAffixDef(e.affixes[i]);
      const ox = (i - (e.affixes.length - 1) / 2) * 7 * zoom;
      ctx.fillStyle = af?.color ?? '#ffe066';
      ctx.beginPath();
      ctx.arc(sx + ox, pipY, 2.8 * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Crisp element icon badge on enemies for instant matchup readability
  const badgeR = Math.max(4.8, (e.isBoss ? 8.5 : colorBlindGlyphs ? 6.8 : 5.4) * zoom);
  drawElementGlyphBadge(
    ctx,
    sx + r * 0.72,
    sy - h * 0.85,
    badgeR,
    meta.color,
    meta.glyph,
    colorBlindGlyphs
  );

  ctx.restore();
}

export function drawDayEvent25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  ev: DayEvent,
  zoom: number,
  time: number,
  assets: AssetManager = assetManager
): void {
  if (ev.resolved) return;
  const color =
    ev.kind === 'merchant'
      ? '#ffd166'
      : ev.kind === 'blessing_altar'
        ? '#9ad8ff'
        : ev.kind === 'wounded_ally'
          ? '#9ee899'
          : '#ff8e72';
  const pulse = 1 + Math.sin(time * 4) * 0.08;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, 2.6 * zoom);
  ctx.setLineDash([5 * zoom, 4 * zoom]);
  ctx.beginPath();
  ctx.ellipse(sx, sy, ev.radius * pulse * zoom, ev.radius * pulse * GROUND_TILT * zoom, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  if (
    assets.drawSprite25D(ctx, assets.resolveDayEventSprite(ev.kind), sx, sy, 56 * zoom, false, {
      animState: 'idle',
      animTime: time
    })
  ) {
    ctx.restore();
    return;
  }

  const bob = Math.sin(time * 3.2) * 4 * zoom;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(sx, sy - 24 * zoom + bob, 11 * zoom, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#10141c';
  ctx.lineWidth = Math.max(1.5, 2 * zoom);
  ctx.stroke();
  ctx.fillStyle = '#10141c';
  ctx.font = `900 ${Math.round(12 * zoom)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ev.kind === 'elite_cache' ? '!' : '?', sx, sy - 24 * zoom + bob);
  ctx.restore();
}

export function drawProjectile(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  p: Projectile,
  zoom: number
): void {
  const r = p.radius * zoom;
  ctx.save();
  if (p.owner === 'player') {
    const ang = Math.atan2(p.vy * GROUND_TILT, p.vx);
    ctx.translate(sx, sy);
    ctx.rotate(ang);
    ctx.fillStyle = p.color;
    ctx.globalAlpha = 0.72;
    ctx.beginPath();
    ctx.moveTo(-r * 2.5, 0);
    ctx.lineTo(0, -r * 0.65);
    ctx.lineTo(0, r * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.ellipse(r * 0.35, 0, r * 1.15, r * 0.78, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    ctx.arc(r * 0.55, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }
  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.arc(sx, sy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.65;
  ctx.beginPath();
  ctx.arc(sx - r * 0.25, sy - r * 0.25, r * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawGroundZone(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  z: GroundZone,
  zoom: number
): void {
  const rx = z.radius * zoom;
  const ry = rx * GROUND_TILT;
  const alpha = Math.min(1, z.life / Math.min(1, z.maxLife)) * 0.34;
  ctx.save();
  const color =
    z.kind === 'burn'
      ? `rgba(255, 108, 45, ${alpha})`
      : z.kind === 'chill'
        ? `rgba(110, 198, 255, ${alpha})`
        : z.kind === 'heal'
          ? `rgba(98, 224, 130, ${alpha})`
          : z.kind === 'thorn'
            ? `rgba(88, 178, 86, ${alpha})`
            : `rgba(255, 226, 92, ${alpha})`;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = Math.max(1.5, 2 * zoom);
  ctx.stroke();
  ctx.restore();
}

export function drawEffect(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  fx: VisualEffect,
  zoom: number,
  targetSx?: number,
  targetSy?: number
): void {
  const progress = 1 - fx.life / fx.maxLife;
  const alpha = Math.max(0, 1 - progress);
  ctx.save();
  ctx.globalAlpha = alpha;
  if (fx.kind === 'ring' || fx.kind === 'burst' || fx.kind === 'levelup') {
    const rad = fx.radius * (0.28 + progress * 0.85) * zoom;
    ctx.strokeStyle = fx.color;
    ctx.lineWidth = Math.max(2, (fx.kind === 'burst' ? 8 : 4.5) * (1 - progress * 0.6) * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy, rad, rad * GROUND_TILT, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (fx.kind === 'lightning' && targetSx !== undefined && targetSy !== undefined) {
    ctx.strokeStyle = fx.color;
    ctx.lineWidth = Math.max(2, 3.5 * zoom);
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    const steps = 4;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const jx = (Math.random() - 0.5) * 20 * zoom;
      const jy = (Math.random() - 0.5) * 16 * zoom;
      ctx.lineTo(sx + (targetSx - sx) * t + jx, sy + (targetSy - sy) * t + jy);
    }
    ctx.lineTo(targetSx, targetSy);
    ctx.stroke();
  } else if (fx.kind === 'slash') {
    ctx.strokeStyle = fx.color;
    ctx.lineWidth = Math.max(2, 5 * zoom);
    ctx.beginPath();
    ctx.arc(sx, sy, fx.radius * 0.7 * zoom, -0.7 + progress, 0.9 + progress);
    ctx.stroke();
  }
  ctx.restore();
}
