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
  const rx = radius * shrink * zoom;
  const ry = rx * GROUND_TILT * 0.65;
  ctx.save();
  ctx.fillStyle = `rgba(10, 12, 16, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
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
  ctx.save();

  // Outer damp bank shadow
  ctx.fillStyle = 'rgba(12, 18, 16, 0.34)';
  ctx.beginPath();
  ctx.ellipse(sx + 1.5 * zoom, sy + 2.5 * zoom, rx * 1.16, ry * 1.19, 0, 0, Math.PI * 2);
  ctx.fill();

  // Organic earthy/mossy shore rim
  ctx.fillStyle = palette.pondRim;
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx * 1.1, ry * 1.13, 0, 0, Math.PI * 2);
  ctx.fill();

  // Recessed inner dark bank lip for 2.5D depth
  ctx.fillStyle = 'rgba(10, 18, 20, 0.48)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 1 * zoom, rx * 1.02, ry * 1.04, 0, 0, Math.PI * 2);
  ctx.fill();

  // Water body with deep-center-to-shallow-edge radial gradient
  ctx.save();
  ctx.translate(sx, sy);
  ctx.scale(1, ry / Math.max(1, rx));
  const waterGrad = ctx.createRadialGradient(-rx * 0.12, -rx * 0.1, rx * 0.08, 0, 0, rx);
  waterGrad.addColorStop(0, 'rgba(14, 34, 42, 0.36)');
  waterGrad.addColorStop(0.65, palette.pond);
  waterGrad.addColorStop(1, palette.pond);
  ctx.fillStyle = palette.pond;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = waterGrad;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Soft upper-left sky/surface reflection highlight arc
  ctx.strokeStyle = 'rgba(210, 238, 252, 0.28)';
  ctx.lineWidth = Math.max(1.5, 2.4 * zoom);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx * 0.72, ry * 0.68, 0, Math.PI * 1.08, Math.PI * 1.62);
  ctx.stroke();

  // 2 staggered animated water ripple ellipses
  for (let i = 0; i < 2; i++) {
    const ripple = 0.25 + ((time * 0.32 + obs.variant * 0.31 + i * 0.45) % 0.7);
    ctx.strokeStyle = `rgba(195, 232, 255, ${(1 - ripple) * 0.32})`;
    ctx.lineWidth = Math.max(1, 1.6 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy, rx * ripple, ry * ripple, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Deterministic biome shore micro-details
  const v = Math.abs(obs.variant);
  if (biome === 'woodland' || biome === 'fen') {
    const padCount = 2 + (v % 2);
    for (let i = 0; i < padCount; i++) {
      const a = v * 1.7 + i * 2.1 + 0.5;
      const px = sx + Math.cos(a) * rx * 0.56;
      const py = sy + Math.sin(a) * ry * 0.54;
      const pr = Math.max(3, (4.8 + (i % 2) * 1.6) * zoom);
      ctx.fillStyle = '#3a6e44';
      ctx.beginPath();
      ctx.ellipse(px, py, pr, pr * GROUND_TILT, a, 0.35, Math.PI * 2 - 0.15);
      ctx.lineTo(px, py);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#5a9458';
      ctx.beginPath();
      ctx.arc(px - pr * 0.25, py - pr * 0.18, pr * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }
    // Tiny shoreline reeds
    for (let i = 0; i < 3; i++) {
      const a = v * 0.9 + 2.3 + i * 0.45;
      const rxp = sx + Math.cos(a) * rx * 1.04;
      const ryp = sy + Math.sin(a) * ry * 1.04;
      ctx.fillStyle = '#2d4e34';
      ctx.fillRect(rxp - 1 * zoom, ryp - 9 * zoom, 2 * zoom, 9 * zoom);
      ctx.fillStyle = '#5e8c54';
      ctx.fillRect(rxp - 1 * zoom, ryp - 9 * zoom, 2 * zoom, 3 * zoom);
    }
  } else if (biome === 'ruins' || biome === 'highlands') {
    for (let i = 0; i < 3; i++) {
      const a = v * 1.3 + i * 1.9;
      const stx = sx + Math.cos(a) * rx * 1.03;
      const sty = sy + Math.sin(a) * ry * 1.03;
      ctx.fillStyle = palette.rockSide;
      ctx.beginPath();
      ctx.ellipse(stx, sty, 5.5 * zoom, 3.8 * zoom, a, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = palette.rockTop;
      ctx.beginPath();
      ctx.ellipse(stx - 1 * zoom, sty - 1 * zoom, 2.8 * zoom, 1.8 * zoom, a, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (biome === 'ashen') {
    for (let i = 0; i < 3; i++) {
      const phase = (time * 0.7 + v * 0.4 + i * 0.33) % 1;
      const ax = sx + Math.cos(v + i * 2.1) * rx * 0.45;
      const ay = sy - phase * 10 * zoom;
      ctx.fillStyle = `rgba(220, 198, 178, ${(1 - phase) * 0.25})`;
      ctx.beginPath();
      ctx.arc(ax, ay, (2 + phase * 3) * zoom, 0, Math.PI * 2);
      ctx.fill();
    }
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
  const obsSpec = assets.resolveObstacleSprite(biomeId, obs.kind);
  if (
    assets.drawSprite25D(ctx, obsSpec, sx, sy, obs.height * zoom * 1.12, obs.variant % 2 === 1, {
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
    // Camp HP ground arc
    const hpRatio = Math.max(0, camp.hp / camp.maxHp);
    const ringR = (camp.radius + 26) * zoom;
    ctx.strokeStyle = 'rgba(15, 20, 28, 0.55)';
    ctx.lineWidth = Math.max(3, 5 * zoom);
    ctx.beginPath();
    ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = hpRatio > 0.5 ? '#6ee787' : hpRatio > 0.25 ? '#ffd166' : '#ff6b6b';
    ctx.beginPath();
    ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, -Math.PI * 0.5, -Math.PI * 0.5 + hpRatio * Math.PI * 2);
    ctx.stroke();

    if (camp.shield > 0) {
      const shRatio = Math.min(1, camp.shield / Math.max(1, Math.max(60, camp.upgrades.palisade * 35)));
      const shR = ringR + 6 * zoom;
      ctx.strokeStyle = '#6ec8ff';
      ctx.lineWidth = Math.max(2, 3.2 * zoom);
      ctx.beginPath();
      ctx.ellipse(sx, sy, shR, shR * GROUND_TILT, 0, -Math.PI * 0.5, -Math.PI * 0.5 + shRatio * Math.PI * 2);
      ctx.stroke();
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

    // Stone ring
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

    // Logs (or custom campfire sprite base)
    const fireSpec = assets.resolveCampStructureSprite('campfire');
    if (
      assets.drawSprite25D(ctx, fireSpec, sx, sy + 6 * zoom, 42 * zoom, false, {
        animState: 'idle',
        animTime: time
      })
    ) {
      // Keep dynamic flame rising above custom campfire base
    } else {
      ctx.strokeStyle = '#5c391e';
      ctx.lineWidth = Math.max(3, 6 * zoom);
      ctx.beginPath();
      ctx.moveTo(sx - 14 * zoom, sy - 4 * zoom);
      ctx.lineTo(sx + 14 * zoom, sy + 6 * zoom);
      ctx.moveTo(sx + 14 * zoom, sy - 4 * zoom);
      ctx.lineTo(sx - 14 * zoom, sy + 6 * zoom);
      ctx.stroke();
    }

    // Flickering multi-layer flame rising in +z (grows brighter with Hearth level)
    const hearthBonus = camp.upgrades.hearth * 5;
    const flick = Math.sin(time * 13) * 4 * zoom;
    const flick2 = Math.cos(time * 9) * 3 * zoom;
    ctx.fillStyle = '#ff6d29';
    ctx.beginPath();
    ctx.moveTo(sx - (16 + camp.upgrades.hearth * 1.4) * zoom, sy);
    ctx.quadraticCurveTo(sx - 10 * zoom, sy - (34 + hearthBonus * 0.6) * zoom + flick, sx + flick2 * 0.4, sy - (44 + hearthBonus) * zoom + flick);
    ctx.quadraticCurveTo(sx + 12 * zoom, sy - (30 + hearthBonus * 0.6) * zoom - flick, sx + (16 + camp.upgrades.hearth * 1.4) * zoom, sy);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = camp.upgrades.hearth >= 3 ? '#fff3a1' : '#ffd147';
    ctx.beginPath();
    ctx.moveTo(sx - 9 * zoom, sy - 2 * zoom);
    ctx.quadraticCurveTo(sx, sy - (30 + hearthBonus * 0.65) * zoom - flick, sx + 9 * zoom, sy - 2 * zoom);
    ctx.closePath();
    ctx.fill();
  } else if (st.kind === 'tent') {
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('tent'), sx, sy + 4 * zoom, 66 * zoom, false)) {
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
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('crates'), sx, sy, 42 * zoom, false)) {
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
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('banner'), sx, sy, st.height * zoom, false)) {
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
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('lantern'), sx, sy, st.height * zoom, false)) {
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
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('palisade'), sx, sy, (44 + camp.upgrades.palisade * 3) * zoom, false)) {
      ctx.restore();
      return;
    }
    const lv = camp.upgrades.palisade;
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
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('watchtower'), sx, sy, st.height * zoom, false)) {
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
    if (assets.drawSprite25D(ctx, assets.resolveCampStructureSprite('totem'), sx, sy, st.height * zoom, false)) {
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

  // Capture ring on ground
  ctx.strokeStyle = shrine.captured ? meta.light : 'rgba(255,255,255,0.28)';
  ctx.lineWidth = Math.max(2, 3 * zoom);
  ctx.beginPath();
  ctx.ellipse(sx, sy, ringR, ringR * GROUND_TILT, 0, 0, Math.PI * 2);
  ctx.stroke();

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
      68 * zoom,
      false,
      { alpha: shrine.captured ? 0.65 : 1, animState: 'idle', animTime: time }
    )
  ) {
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
  const rx = 38 * zoom;
  const ry = rx * GROUND_TILT;
  const mainEl = portal.elements[0] ?? 'neutral';
  const color = getElementMeta(mainEl).color;
  ctx.save();
  ctx.fillStyle = portal.active ? 'rgba(20, 12, 28, 0.85)' : 'rgba(20, 18, 28, 0.45)';
  ctx.beginPath();
  ctx.ellipse(sx, sy, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  const pulse = 1 + Math.sin(time * 5 + portal.x) * (portal.active ? 0.14 : 0.04);
  ctx.strokeStyle = color;
  ctx.lineWidth = Math.max(2, (portal.active ? 4.5 : 2.5) * zoom);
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
