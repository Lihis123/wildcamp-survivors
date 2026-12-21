import { hasAnyAffordableCampAction } from '../engine/camp';
import { COOP_REVIVE_RADIUS, getAlivePlayers, getAllPlayers, getLocalPlayer } from '../engine/coop';
import { getBiomeDef, getEnemyDef } from '../content/index';
import { getElementMeta } from '../engine/elements';
import { getStatValue } from '../engine/modifiers';
import type {
  CampStructure,
  CompanionInstance,
  DayEvent,
  EnemyInstance,
  GameState,
  Obstacle,
  Pickup,
  PlayerState,
  Projectile,
  Shrine
} from '../engine/types';
import { assetManager, type AssetManager } from './assets';
import {
  GROUND_TILT,
  createCamera,
  updateCamera,
  worldToScreen,
  type Camera,
  type Viewport
} from './projection';
import {
  drawCampStructure25D,
  drawCompanion25D,
  drawDayEvent25D,
  drawEffect,
  drawEnemy25D,
  drawGroundShadow,
  drawGroundZone,
  drawObstacle25D,
  drawPickup25D,
  drawPlayer25D,
  drawPond,
  drawPortal,
  drawProjectile,
  drawShrine25D
} from './sprites';

export interface JoystickVisual {
  active: boolean;
  originX: number;
  originY: number;
  currentX: number;
  currentY: number;
}

export interface RenderOptions {
  screenShake?: boolean;
  reducedMotion?: boolean;
  colorBlindGlyphs?: boolean;
}

type DrawCmdKind =
  | 'obstacle'
  | 'structure'
  | 'shrine'
  | 'dayEvent'
  | 'pickup'
  | 'rallyFlag'
  | 'player'
  | 'companion'
  | 'enemy'
  | 'projectile';

interface DrawCommand {
  kind: DrawCmdKind;
  sortY: number;
  sx: number;
  sy: number;
  alpha: number;
  ref: unknown;
}

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  readonly camera: Camera;
  readonly viewport: Viewport;
  readonly assets: AssetManager;
  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D;
  private lightSpriteCanvas: HTMLCanvasElement;
  private drawQueue: DrawCommand[] = [];
  private activeQueue: DrawCommand[] = [];
  private drawQueueCount = 0;

  constructor(canvas: HTMLCanvasElement, assets: AssetManager = assetManager) {
    this.canvas = canvas;
    this.assets = assets;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context.');
    }
    this.ctx = ctx;
    this.camera = createCamera();
    this.viewport = { width: 1280, height: 720 };

    this.lightCanvas = document.createElement('canvas');
    const lCtx = this.lightCanvas.getContext('2d');
    if (!lCtx) {
      throw new Error('Could not acquire lighting canvas context.');
    }
    this.lightCtx = lCtx;

    // Pre-bake a reusable radial gradient sprite so lighting never allocates per-frame gradients
    this.lightSpriteCanvas = document.createElement('canvas');
    this.lightSpriteCanvas.width = 128;
    this.lightSpriteCanvas.height = 128;
    const sCtx = this.lightSpriteCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 64);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 128, 128);
    }
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.viewport.width = width;
    this.viewport.height = height;

    if (this.canvas.width !== Math.round(width * dpr) || this.canvas.height !== Math.round(height * dpr)) {
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Lightmap runs at half resolution for fast mobile performance
    const lw = Math.max(1, Math.round(width * 0.5));
    const lh = Math.max(1, Math.round(height * 0.5));
    if (this.lightCanvas.width !== lw || this.lightCanvas.height !== lh) {
      this.lightCanvas.width = lw;
      this.lightCanvas.height = lh;
    }
  }

  render(
    state: GameState,
    dt: number,
    joystick: JoystickVisual,
    options: RenderOptions = {}
  ): void {
    const reducedMotion = Boolean(options.reducedMotion);
    const allowShake = (options.screenShake ?? true) && !reducedMotion;
    const colorBlindGlyphs = Boolean(options.colorBlindGlyphs);

    this.resize();
    updateCamera(this.camera, state, this.viewport, dt, allowShake);

    const ctx = this.ctx;
    const cam = this.camera;
    const vp = this.viewport;
    const zoom = cam.zoom;
    const palette = getBiomeDef(state.map.biome).palette;

    // 1. Background fill & world ground ellipse (supports optional seamless biome tile patterns)
    const center = worldToScreen(0, 0, 0, cam, vp);
    const outerPat = this.assets.getPattern(ctx, this.assets.resolveBiomeOuterTexture(state.map.biome));
    if (outerPat) {
      ctx.save();
      ctx.fillStyle = outerPat;
      ctx.translate(center.x, center.y);
      ctx.scale(zoom, zoom * GROUND_TILT);
      const halfW = vp.width / zoom + Math.abs(center.x) / zoom + 512;
      const halfH = vp.height / (zoom * GROUND_TILT) + Math.abs(center.y) / (zoom * GROUND_TILT) + 512;
      ctx.fillRect(-halfW, -halfH, halfW * 2, halfH * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = palette.outer;
      ctx.fillRect(0, 0, vp.width, vp.height);
    }

    const wrx = state.map.worldRadius * zoom;
    const wry = wrx * GROUND_TILT;

    const groundPat = this.assets.getPattern(ctx, this.assets.resolveBiomeGroundTexture(state.map.biome));
    if (groundPat) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, wrx, wry, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(center.x, center.y);
      ctx.scale(zoom, zoom * GROUND_TILT);
      ctx.fillStyle = groundPat;
      const wr = state.map.worldRadius;
      ctx.fillRect(-wr, -wr, wr * 2, wr * 2);
      ctx.restore();
    } else {
      ctx.fillStyle = palette.base;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, wrx, wry, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Organic ground patches
    for (const gp of state.map.groundPatches) {
      const p = worldToScreen(gp.x, gp.y, 0, cam, vp);
      ctx.save();
      ctx.fillStyle = gp.shade >= 0 ? palette.patchLight : palette.patchDark;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, gp.rx * zoom, gp.ry * GROUND_TILT * zoom, gp.angle, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Winding dirt roads from camp to portals
    ctx.save();
    ctx.strokeStyle = palette.road;
    ctx.globalAlpha = 0.58;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(10, 48 * zoom);
    for (const road of state.map.roads) {
      if (road.length < 2) continue;
      ctx.beginPath();
      const first = worldToScreen(road[0].x, road[0].y, 0, cam, vp);
      ctx.moveTo(first.x, first.y);
      for (let i = 1; i < road.length; i++) {
        const pt = worldToScreen(road[i].x, road[i].y, 0, cam, vp);
        ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Persistent Main Camp clearing ring
    ctx.save();
    ctx.fillStyle = 'rgba(164, 134, 92, 0.42)';
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, state.camp.safeRadius * 0.88 * zoom, state.camp.safeRadius * 0.88 * GROUND_TILT * zoom, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 224, 150, 0.25)';
    ctx.lineWidth = Math.max(1.5, 2.5 * zoom);
    ctx.setLineDash([8 * zoom, 8 * zoom]);
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, state.camp.safeRadius * zoom, state.camp.safeRadius * GROUND_TILT * zoom, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Subtle pulsing gold beacon around campfire when an upgrade/repair is affordable during Day
    if (state.phase === 'DAY' && hasAnyAffordableCampAction(state.camp, state.resources)) {
      const pulse = 1 + Math.sin(state.time * 4) * 0.08;
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 214, 102, 0.65)';
      ctx.lineWidth = Math.max(2, 3.2 * zoom);
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, 76 * pulse * zoom, 76 * pulse * GROUND_TILT * zoom, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // World border ring
    ctx.strokeStyle = 'rgba(18, 22, 20, 0.65)';
    ctx.lineWidth = Math.max(4, 10 * zoom);
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, wrx, wry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 2. Ground-plane ponds, zones, portals, rally zone, charger telegraphs
    for (const obs of state.map.obstacles) {
      if (obs.kind !== 'pond') continue;
      const sp = worldToScreen(obs.x, obs.y, 0, cam, vp);
      if (sp.x < -120 || sp.x > vp.width + 120 || sp.y < -120 || sp.y > vp.height + 120) continue;
      drawPond(ctx, sp.x, sp.y, obs, zoom, palette, state.time);
    }

    for (const z of state.zones) {
      const sp = worldToScreen(z.x, z.y, 0, cam, vp);
      drawGroundZone(ctx, sp.x, sp.y, z, zoom);
    }

    for (const portal of state.map.portals) {
      const sp = worldToScreen(portal.x, portal.y, 0, cam, vp);
      if (sp.x < -120 || sp.x > vp.width + 120 || sp.y < -120 || sp.y > vp.height + 120) continue;
      drawPortal(ctx, sp.x, sp.y, portal, zoom, state.time, colorBlindGlyphs);
    }

    // Per-player Rally Beacons & Focus reticles
    const allPlayers = getAllPlayers(state);
    if (state.coopMode) {
      for (const pl of allPlayers) {
        const ringColor = pl.color ?? '#ffd166';
        if (pl.rallyPoint) {
          const rp = worldToScreen(pl.rallyPoint.x, pl.rallyPoint.y, 0, cam, vp);
          const pulse = 1 + Math.sin(state.time * 6) * 0.08;
          ctx.save();
          ctx.strokeStyle = ringColor;
          ctx.lineWidth = Math.max(2, 2.6 * zoom);
          ctx.setLineDash([6 * zoom, 5 * zoom]);
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, 48 * pulse * zoom, 48 * pulse * GROUND_TILT * zoom, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
        if (pl.focusTargetId) {
          const target = state.enemies.find((e) => e.id === pl.focusTargetId && e.hp > 0);
          if (target) {
            const tp = worldToScreen(target.x, target.y, 0, cam, vp);
            const pulse = 1 + Math.sin(state.time * 10) * 0.1;
            const rx = (target.radius + 14) * pulse * zoom;
            const ry = rx * GROUND_TILT;
            ctx.save();
            ctx.strokeStyle = ringColor;
            ctx.lineWidth = Math.max(2.2, 3.0 * zoom);
            ctx.beginPath();
            ctx.ellipse(tp.x, tp.y, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          }
        }
        // Colored player ring & revive aura
        const pp = worldToScreen(pl.x, pl.y, 0, cam, vp);
        if (pl.downed) {
          const pulse = 1 + Math.sin(state.time * 8) * 0.06;
          ctx.save();
          ctx.strokeStyle = (pl.reviveProgress ?? 0) > 0 ? '#8ff0a4' : '#ff6b6b';
          ctx.lineWidth = Math.max(2.5, 3.2 * zoom);
          ctx.setLineDash([8 * zoom, 6 * zoom]);
          ctx.beginPath();
          ctx.ellipse(
            pp.x,
            pp.y,
            COOP_REVIVE_RADIUS * pulse * zoom,
            COOP_REVIVE_RADIUS * pulse * GROUND_TILT * zoom,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        } else {
          ctx.save();
          ctx.strokeStyle = ringColor;
          ctx.globalAlpha = 0.72;
          ctx.lineWidth = Math.max(1.8, 2.4 * zoom);
          ctx.beginPath();
          ctx.ellipse(pp.x, pp.y, (pl.radius + 7) * zoom, (pl.radius + 7) * GROUND_TILT * zoom, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    } else {
      if (state.rallyPoint) {
        const rp = worldToScreen(state.rallyPoint.x, state.rallyPoint.y, 0, cam, vp);
        const pulse = 1 + Math.sin(state.time * 6) * 0.08;
        ctx.save();
        ctx.strokeStyle = '#ffd166';
        ctx.lineWidth = Math.max(2, 2.8 * zoom);
        ctx.setLineDash([6 * zoom, 5 * zoom]);
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, 48 * pulse * zoom, 48 * pulse * GROUND_TILT * zoom, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Focus target reticle on ground
      if (state.focusTargetId) {
        const target = state.enemies.find((e) => e.id === state.focusTargetId && e.hp > 0);
        if (target) {
          const tp = worldToScreen(target.x, target.y, 0, cam, vp);
          const pulse = 1 + Math.sin(state.time * 10) * 0.1;
          const rx = (target.radius + 14) * pulse * zoom;
          const ry = rx * GROUND_TILT;
          ctx.save();
          ctx.strokeStyle = '#ff5f6d';
          ctx.lineWidth = Math.max(2.2, 3.2 * zoom);
          ctx.beginPath();
          ctx.ellipse(tp.x, tp.y, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        }
      }
    }

    // Enemy AoE slam windup warning circles
    for (const e of state.enemies) {
      if (e.attackWindupTimer <= 0 || e.attackWindupDuration <= 0) continue;
      const def = getEnemyDef(e.archetype);
      if (!def.aoeSlamRadius || def.aoeSlamRadius <= 0) continue;
      const wp = worldToScreen(e.windupOriginX, e.windupOriginY, 0, cam, vp);
      const frac = 1 - Math.max(0, Math.min(1, e.attackWindupTimer / e.attackWindupDuration));
      const rx = def.aoeSlamRadius * zoom;
      const ry = rx * GROUND_TILT;
      ctx.save();
      ctx.fillStyle = `rgba(255, 80, 75, ${0.14 + frac * 0.22})`;
      ctx.beginPath();
      ctx.ellipse(wp.x, wp.y, rx * frac, ry * frac, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 110, 95, ${0.55 + frac * 0.35})`;
      ctx.lineWidth = Math.max(2, 2.8 * zoom);
      ctx.beginPath();
      ctx.ellipse(wp.x, wp.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Charger windup telegraphs & active lunge streaks
    for (const e of state.enemies) {
      if (!e.chargeDir) continue;
      const a = worldToScreen(e.x, e.y, 0, cam, vp);
      const b = worldToScreen(e.x + e.chargeDir.x * 130, e.y + e.chargeDir.y * 130, 0, cam, vp);
      ctx.save();
      if (e.chargeWindup > 0) {
        const pulse = 0.55 + Math.sin(state.time * 28) * 0.25;
        ctx.strokeStyle = `rgba(255, 80, 65, ${pulse})`;
        ctx.lineWidth = Math.max(3, 10 * zoom);
        ctx.lineCap = 'round';
        ctx.setLineDash([10 * zoom, 8 * zoom]);
      } else {
        ctx.strokeStyle = 'rgba(255, 130, 75, 0.85)';
        ctx.lineWidth = Math.max(5, 16 * zoom);
        ctx.lineCap = 'round';
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }

    // 3. Ground shadows
    for (const obs of state.map.obstacles) {
      if (obs.kind === 'pond') continue;
      const sp = worldToScreen(obs.x, obs.y, 0, cam, vp);
      if (sp.x < -140 || sp.x > vp.width + 140 || sp.y < -140 || sp.y > vp.height + 140) continue;
      drawGroundShadow(ctx, sp.x, sp.y, obs.radius * 1.35, 0, zoom, 0.28);
    }
    for (const st of state.camp.structures) {
      const sp = worldToScreen(st.x, st.y, 0, cam, vp);
      drawGroundShadow(ctx, sp.x, sp.y, st.radius * 1.25, 0, zoom, 0.3);
    }
    for (const p of state.map.pickups) {
      if (p.collected) continue;
      const sp = worldToScreen(p.x, p.y, 0, cam, vp);
      drawGroundShadow(ctx, sp.x, sp.y, 14, 10, zoom, 0.32);
    }
    for (const pl of allPlayers) {
      const sp = worldToScreen(pl.x, pl.y, 0, cam, vp);
      drawGroundShadow(ctx, sp.x, sp.y, pl.radius * 1.15, pl.z, zoom, pl.downed ? 0.2 : 0.38);
    }
    for (const c of state.companions) {
      const sp = worldToScreen(c.x, c.y, 0, cam, vp);
      drawGroundShadow(ctx, sp.x, sp.y, c.radius * 1.1, c.z, zoom, c.fainted ? 0.18 : 0.34);
    }
    for (const e of state.enemies) {
      const sp = worldToScreen(e.x, e.y, 0, cam, vp);
      drawGroundShadow(ctx, sp.x, sp.y, e.radius * 1.1, e.z, zoom, 0.34);
    }
    for (const pr of state.projectiles) {
      const sp = worldToScreen(pr.x, pr.y, 0, cam, vp);
      drawGroundShadow(ctx, sp.x, sp.y, pr.radius * 0.9, pr.z, zoom, 0.24);
    }

    // 4. Y-Sorted 2.5D upright draw queue (reused tagged structs — zero per-frame closures)
    this.drawQueueCount = 0;
    const pushCmd = (
      kind: DrawCmdKind,
      sortY: number,
      sx: number,
      sy: number,
      ref: unknown,
      alpha = 1
    ) => {
      const idx = this.drawQueueCount++;
      let cmd = this.drawQueue[idx];
      if (!cmd) {
        cmd = { kind, sortY, sx, sy, alpha, ref };
        this.drawQueue[idx] = cmd;
      } else {
        cmd.kind = kind;
        cmd.sortY = sortY;
        cmd.sx = sx;
        cmd.sy = sy;
        cmd.alpha = alpha;
        cmd.ref = ref;
      }
    };

    const localPlayer = getLocalPlayer(state);
    for (const obs of state.map.obstacles) {
      if (obs.kind === 'pond') continue;
      const sp = worldToScreen(obs.x, obs.y, 0, cam, vp);
      if (sp.x < -160 || sp.x > vp.width + 160 || sp.y < -180 || sp.y > vp.height + 200) continue;
      // Fade obstacle slightly if local trainer stands directly behind its tall silhouette
      const behindObs =
        localPlayer.y < obs.y &&
        localPlayer.y > obs.y - obs.height * 1.35 &&
        Math.abs(localPlayer.x - obs.x) < obs.radius * 1.5;
      pushCmd('obstacle', obs.y, sp.x, sp.y, obs, behindObs ? 0.52 : 1);
    }

    for (const st of state.camp.structures) {
      const sp = worldToScreen(st.x, st.y, 0, cam, vp);
      pushCmd('structure', st.y, sp.x, sp.y, st);
    }

    for (const shrine of state.map.shrines) {
      const sp = worldToScreen(shrine.x, shrine.y, 0, cam, vp);
      if (sp.x < -120 || sp.x > vp.width + 120 || sp.y < -140 || sp.y > vp.height + 140) continue;
      pushCmd('shrine', shrine.y, sp.x, sp.y, shrine);
    }

    for (const ev of state.map.dayEvents ?? []) {
      if (ev.resolved) continue;
      const sp = worldToScreen(ev.x, ev.y, 0, cam, vp);
      if (sp.x < -120 || sp.x > vp.width + 120 || sp.y < -140 || sp.y > vp.height + 140) continue;
      pushCmd('dayEvent', ev.y, sp.x, sp.y, ev);
    }

    for (const p of state.map.pickups) {
      if (p.collected) continue;
      const sp = worldToScreen(p.x, p.y, 0, cam, vp);
      pushCmd('pickup', p.y, sp.x, sp.y, p);
    }

    if (state.coopMode) {
      for (const pl of allPlayers) {
        if (pl.rallyPoint) {
          const rp = worldToScreen(pl.rallyPoint.x, pl.rallyPoint.y, 0, cam, vp);
          pushCmd('rallyFlag', pl.rallyPoint.y, rp.x, rp.y, pl.color ?? '#ffd166');
        }
      }
    } else if (state.rallyPoint) {
      const rp = worldToScreen(state.rallyPoint.x, state.rallyPoint.y, 0, cam, vp);
      pushCmd('rallyFlag', state.rallyPoint.y, rp.x, rp.y, '#ffd166');
    }

    for (const pl of allPlayers) {
      const sp = worldToScreen(pl.x, pl.y, pl.z, cam, vp);
      pushCmd('player', pl.y, sp.x, sp.y, pl, pl.downed ? 0.58 : 1);
    }

    for (const c of state.companions) {
      const sp = worldToScreen(c.x, c.y, c.z, cam, vp);
      pushCmd('companion', c.y, sp.x, sp.y, c);
    }

    for (const e of state.enemies) {
      const sp = worldToScreen(e.x, e.y, e.z, cam, vp);
      if (sp.x < -120 || sp.x > vp.width + 120 || sp.y < -160 || sp.y > vp.height + 120) continue;
      pushCmd('enemy', e.y, sp.x, sp.y, e);
    }

    for (const pr of state.projectiles) {
      const sp = worldToScreen(pr.x, pr.y, pr.z, cam, vp);
      pushCmd('projectile', pr.y, sp.x, sp.y, pr);
    }

    const active = this.activeQueue;
    active.length = this.drawQueueCount;
    for (let i = 0; i < this.drawQueueCount; i++) {
      active[i] = this.drawQueue[i];
    }
    active.sort((a, b) => a.sortY - b.sortY);

    for (let i = 0; i < this.drawQueueCount; i++) {
      const cmd = active[i];
      switch (cmd.kind) {
        case 'obstacle':
          drawObstacle25D(
            ctx,
            cmd.sx,
            cmd.sy,
            cmd.ref as Obstacle,
            zoom,
            palette,
            cmd.alpha,
            state.map.biome,
            this.assets
          );
          break;
        case 'structure':
          drawCampStructure25D(
            ctx,
            cmd.sx,
            cmd.sy,
            cmd.ref as CampStructure,
            state.camp,
            zoom,
            state.time,
            this.assets
          );
          break;
        case 'shrine':
          drawShrine25D(ctx, cmd.sx, cmd.sy, cmd.ref as Shrine, zoom, state.time, this.assets);
          break;
        case 'dayEvent':
          drawDayEvent25D(ctx, cmd.sx, cmd.sy, cmd.ref as DayEvent, zoom, state.time, this.assets);
          break;
        case 'pickup':
          drawPickup25D(ctx, cmd.sx, cmd.sy, cmd.ref as Pickup, zoom, this.assets);
          break;
        case 'rallyFlag':
          ctx.save();
          ctx.strokeStyle = '#6b4e16';
          ctx.lineWidth = Math.max(2, 3 * zoom);
          ctx.beginPath();
          ctx.moveTo(cmd.sx, cmd.sy);
          ctx.lineTo(cmd.sx, cmd.sy - 36 * zoom);
          ctx.stroke();
          ctx.fillStyle = (typeof cmd.ref === 'string' && cmd.ref) || '#ffd166';
          ctx.beginPath();
          ctx.moveTo(cmd.sx, cmd.sy - 36 * zoom);
          ctx.lineTo(cmd.sx + 18 * zoom, cmd.sy - 29 * zoom);
          ctx.lineTo(cmd.sx, cmd.sy - 22 * zoom);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          break;
        case 'player': {
          const pl = cmd.ref as PlayerState;
          ctx.save();
          if (cmd.alpha < 1) ctx.globalAlpha = cmd.alpha;
          drawPlayer25D(
            ctx,
            cmd.sx,
            cmd.sy,
            pl,
            zoom,
            pl.trainerId ?? state.trainerId,
            this.assets,
            state.time,
            reducedMotion
          );
          ctx.restore();
          if (state.coopMode) {
            const nameLabel = pl.downed ? `${pl.name ?? 'Trainer'} · DOWN` : (pl.name ?? 'Trainer');
            const badgeY = cmd.sy - (pl.height + 24) * zoom;
            ctx.save();
            ctx.font = `700 ${Math.max(10, Math.round(11 * zoom))}px system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            const textW = ctx.measureText(nameLabel).width + 12;
            ctx.fillStyle = 'rgba(12, 16, 24, 0.78)';
            ctx.beginPath();
            ctx.roundRect(cmd.sx - textW * 0.5, badgeY - 9, textW, 18, 9);
            ctx.fill();
            ctx.strokeStyle = pl.downed ? '#ff6b6b' : (pl.color ?? '#63e6be');
            ctx.lineWidth = 1.5;
            ctx.stroke();
            ctx.fillStyle = pl.downed ? '#ff9c9c' : '#f2f6ff';
            ctx.fillText(nameLabel, cmd.sx, badgeY + 0.5);

            if (pl.downed) {
              const prog = Math.max(0, Math.min(1, pl.reviveProgress ?? 0));
              const ringR = 16 * zoom;
              ctx.strokeStyle = 'rgba(255, 107, 107, 0.55)';
              ctx.lineWidth = 3.5;
              ctx.beginPath();
              ctx.arc(cmd.sx, cmd.sy - 14 * zoom, ringR, 0, Math.PI * 2);
              ctx.stroke();
              if (prog > 0) {
                ctx.strokeStyle = '#8ff0a4';
                ctx.beginPath();
                ctx.arc(cmd.sx, cmd.sy - 14 * zoom, ringR, -Math.PI * 0.5, -Math.PI * 0.5 + prog * Math.PI * 2);
                ctx.stroke();
              }
            }
            ctx.restore();
          }
          break;
        }
        case 'companion':
          drawCompanion25D(
            ctx,
            cmd.sx,
            cmd.sy,
            cmd.ref as CompanionInstance,
            zoom,
            state.time,
            colorBlindGlyphs,
            this.assets,
            reducedMotion
          );
          break;
        case 'enemy':
          drawEnemy25D(
            ctx,
            cmd.sx,
            cmd.sy,
            cmd.ref as EnemyInstance,
            zoom,
            colorBlindGlyphs,
            this.assets,
            state.time,
            reducedMotion
          );
          break;
        case 'projectile':
          drawProjectile(ctx, cmd.sx, cmd.sy, cmd.ref as Projectile, zoom);
          break;
      }
    }

    // 5. Atmospheric Dusk/Night lighting cutout pass (Don't Starve mood)
    const darkness = this.computeDarkness(state);
    if (darkness > 0.01) {
      this.renderLightingOverlay(state, darkness);
    }

    // 6. Combat visual effects, particles & floating damage numbers (above darkness so combat pops)
    for (const fx of state.effects) {
      const sp = worldToScreen(fx.x, fx.y, fx.z, cam, vp);
      if (fx.targetX !== undefined && fx.targetY !== undefined) {
        const tp = worldToScreen(fx.targetX, fx.targetY, 16, cam, vp);
        drawEffect(ctx, sp.x, sp.y, fx, zoom, tp.x, tp.y);
      } else {
        drawEffect(ctx, sp.x, sp.y, fx, zoom);
      }
    }

    if (state.particles.length > 0) {
      const step = reducedMotion ? 2 : 1;
      ctx.save();
      for (let i = 0; i < state.particles.length; i += step) {
        const pt = state.particles[i];
        const sp = worldToScreen(pt.x, pt.y, pt.z, cam, vp);
        const alpha = Math.max(0, Math.min(1, pt.life / Math.max(0.01, pt.maxLife)));
        ctx.globalAlpha = alpha;
        ctx.fillStyle = pt.color;
        const r = Math.max(1.2, pt.size * zoom * (0.55 + alpha * 0.45));
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of state.floatingTexts) {
      const sp = worldToScreen(ft.x, ft.y, ft.z, cam, vp);
      const alpha = Math.max(0, Math.min(1, ft.life / Math.min(0.4, ft.maxLife)));
      ctx.globalAlpha = alpha;
      const size = Math.round(14 * ft.scale * Math.max(0.85, zoom));
      ctx.font = `800 ${size}px system-ui, -apple-system, sans-serif`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = 'rgba(10, 12, 18, 0.85)';
      ctx.strokeText(ft.text, sp.x, sp.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, sp.x, sp.y);
    }
    ctx.restore();

    // 7. Offscreen edge pointers (Camp during Day when far, Downed teammates, Active Portals, Boss)
    if (state.phase === 'DAY' && Math.hypot(localPlayer.x, localPlayer.y) > 420) {
      this.drawEdgePointer(0, 0, '#ffd166', 'CAMP');
    }
    if (state.coopMode) {
      for (const pl of allPlayers) {
        if (pl === localPlayer || !pl.downed) continue;
        this.drawEdgePointer(pl.x, pl.y, '#ff6b6b', 'REVIVE!');
      }
    }
    if (state.phase === 'DAY') {
      for (const s of state.map.shrines) {
        if (s.captured) continue;
        this.drawEdgePointer(s.x, s.y, getElementMeta(s.element).light, s.guarded ? 'GUARDED' : 'SHRINE');
      }
      for (const ev of state.map.dayEvents ?? []) {
        if (ev.resolved) continue;
        this.drawEdgePointer(ev.x, ev.y, '#ffd166', 'EVENT');
      }
    } else if (state.phase === 'DUSK' || state.phase === 'NIGHT') {
      for (const p of state.map.portals) {
        if (!p.active) continue;
        this.drawEdgePointer(p.x, p.y, getElementMeta(p.elements[0] ?? 'neutral').color, '');
      }
      const boss = state.enemies.find((e) => e.isBoss);
      if (boss) {
        this.drawEdgePointer(boss.x, boss.y, '#ff5f6d', 'BOSS');
      }
    }

    // 8. Touch virtual joystick visual overlay
    if (joystick.active) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.fillStyle = 'rgba(18, 24, 34, 0.28)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(joystick.originX, joystick.originY, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 224, 130, 0.85)';
      ctx.beginPath();
      ctx.arc(joystick.currentX, joystick.currentY, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private computeDarkness(state: GameState): number {
    if (state.phase === 'NIGHT') return 0.52;
    if (state.phase === 'DUSK') {
      const t = 1 - Math.max(0, state.phaseTimer / Math.max(0.01, state.phaseDuration));
      return t * 0.52;
    }
    if (state.phase === 'DAWN') {
      const t = Math.max(0, state.phaseTimer / Math.max(0.01, state.phaseDuration));
      return t * 0.45;
    }
    return 0;
  }

  private renderLightingOverlay(state: GameState, darkness: number): void {
    const lCtx = this.lightCtx;
    const lw = this.lightCanvas.width;
    const lh = this.lightCanvas.height;
    const sxScale = lw / this.viewport.width;
    const syScale = lh / this.viewport.height;
    const zoom = this.camera.zoom;

    lCtx.globalCompositeOperation = 'source-over';
    lCtx.clearRect(0, 0, lw, lh);
    lCtx.fillStyle = `rgba(10, 14, 30, ${darkness})`;
    lCtx.fillRect(0, 0, lw, lh);

    lCtx.globalCompositeOperation = 'destination-out';
    const lightSprite = this.lightSpriteCanvas;
    const punchLight = (wx: number, wy: number, wz: number, radius: number, strength = 1) => {
      const sp = worldToScreen(wx, wy, wz, this.camera, this.viewport);
      const lx = sp.x * sxScale;
      const ly = sp.y * syScale;
      const lr = radius * zoom * sxScale;
      if (lx + lr < 0 || lx - lr > lw || ly + lr < 0 || ly - lr > lh) return;
      lCtx.globalAlpha = strength;
      lCtx.drawImage(lightSprite, lx - lr, ly - lr, lr * 2, lr * 2);
    };

    // Campfire warm glow (scales with campfireLightRadius modifier) + lanterns + watchtowers + totem
    const flicker = Math.sin(state.time * 8) * 14;
    const campLightRadius = getStatValue(state, 320, 'campfireLightRadius');
    punchLight(0, 0, 20, campLightRadius + flicker, 1);
    for (const st of state.camp.structures) {
      if (st.kind === 'lantern') {
        punchLight(st.x, st.y, 44, 155, 0.85);
      } else if (st.kind === 'watchtower') {
        punchLight(st.x, st.y, st.height - 6, 135, 0.88);
      } else if (st.kind === 'totem') {
        punchLight(st.x, st.y, st.height - 10, 115, 0.78);
      }
    }

    // Trainers & companions
    for (const pl of getAlivePlayers(state)) {
      punchLight(pl.x, pl.y, 18, 210, 0.95);
    }
    for (const c of state.companions) {
      if (c.fainted) continue;
      punchLight(c.x, c.y, 16, getElementMeta(c.element).emitsLight ? 155 : 110, 0.82);
    }

    // Glowing projectiles
    for (const p of state.projectiles) {
      if (getElementMeta(p.element).emitsLight) {
        punchLight(p.x, p.y, p.z, 70, 0.65);
      }
    }

    // Draw lightmap onto main canvas
    lCtx.globalAlpha = 1;
    this.ctx.drawImage(this.lightCanvas, 0, 0, this.viewport.width, this.viewport.height);
  }

  private drawEdgePointer(wx: number, wy: number, color: string, label: string): void {
    const vp = this.viewport;
    const sp = worldToScreen(wx, wy, 0, this.camera, vp);
    const pad = 42;
    if (sp.x >= pad && sp.x <= vp.width - pad && sp.y >= pad + 40 && sp.y <= vp.height - pad - 40) {
      return;
    }

    const cx = vp.width * 0.5;
    const cy = vp.height * 0.5;
    const angle = Math.atan2(sp.y - cy, sp.x - cx);
    const rx = vp.width * 0.5 - pad;
    const ry = vp.height * 0.5 - (pad + 38);
    const px = cx + Math.cos(angle) * Math.min(rx, ry / Math.max(0.01, Math.abs(Math.sin(angle)))) * (Math.abs(Math.cos(angle)) * ry > Math.abs(Math.sin(angle)) * rx ? 1 : 0.95);
    const py = cy + Math.sin(angle) * Math.min(ry, rx / Math.max(0.01, Math.abs(Math.cos(angle)))) * 0.92;

    const clampedX = Math.max(pad, Math.min(vp.width - pad, px));
    const clampedY = Math.max(pad + 50, Math.min(vp.height - pad - 60, py));

    const ctx = this.ctx;
    ctx.save();
    ctx.translate(clampedX, clampedY);
    ctx.rotate(angle);
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(10, 12, 18, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, -7);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (label) {
      ctx.save();
      ctx.font = '700 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = color;
      ctx.fillText(label, clampedX, clampedY + 18);
      ctx.restore();
    }
  }
}
