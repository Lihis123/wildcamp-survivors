import {
  BIOMES_LIVE,
  getAllBiomes,
  getBiomeDef,
  getCoreElements,
  type BiomeDef
} from '../content/index';
import { CAMP_SAFE_RADIUS } from './camp';
import { hashSeed, mulberry32, pick, randInt, randRange, shuffle } from './rng';
import type {
  BiomeId,
  DayEvent,
  DayEventKind,
  GroundPatch,
  MapData,
  NavGrid,
  Obstacle,
  ObstacleKind,
  Pickup,
  Shrine,
  SpawnPortal,
  Vec2
} from './types';

export const WORLD_RADIUS = 1220;
const GRID_SIZE = 52;
const GRID_CELL_SIZE = 50;
const GRID_ORIGIN = -(GRID_SIZE * GRID_CELL_SIZE) / 2;

export type BiomeDefinition = BiomeDef;
export const BIOMES: readonly BiomeDef[] = BIOMES_LIVE;

function pickWeightedKind(
  rng: () => number,
  weights: { kind: ObstacleKind; weight: number }[]
): ObstacleKind {
  let total = 0;
  for (const w of weights) total += w.weight;
  let roll = rng() * total;
  for (const w of weights) {
    roll -= w.weight;
    if (roll <= 0) return w.kind;
  }
  return weights[0].kind;
}

function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

function distToPolyline(px: number, py: number, pts: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment(px, py, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    if (d < best) best = d;
  }
  return best;
}

function worldToGrid(x: number, y: number): { gx: number; gy: number } {
  return {
    gx: Math.floor((x - GRID_ORIGIN) / GRID_CELL_SIZE),
    gy: Math.floor((y - GRID_ORIGIN) / GRID_CELL_SIZE)
  };
}

function gridToWorld(gx: number, gy: number): Vec2 {
  return {
    x: GRID_ORIGIN + (gx + 0.5) * GRID_CELL_SIZE,
    y: GRID_ORIGIN + (gy + 0.5) * GRID_CELL_SIZE
  };
}

function inGrid(gx: number, gy: number): boolean {
  return gx >= 0 && gx < GRID_SIZE && gy >= 0 && gy < GRID_SIZE;
}

export function buildNavGrid(obstacles: Obstacle[], worldRadius: number): NavGrid {
  const total = GRID_SIZE * GRID_SIZE;
  const blocked = new Uint8Array(total);
  const dist = new Int16Array(total);
  const flowX = new Float32Array(total);
  const flowY = new Float32Array(total);
  dist.fill(-1);

  for (let gy = 0; gy < GRID_SIZE; gy++) {
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const idx = gy * GRID_SIZE + gx;
      const wp = gridToWorld(gx, gy);
      const r = Math.hypot(wp.x, wp.y);
      if (r > worldRadius - 12) {
        blocked[idx] = 1;
        continue;
      }
      for (const obs of obstacles) {
        const pad = obs.kind === 'pond' ? 6 : 16;
        if (Math.hypot(wp.x - obs.x, wp.y - obs.y) < obs.radius + pad) {
          blocked[idx] = 1;
          break;
        }
      }
    }
  }

  const center = worldToGrid(0, 0);
  const startIdx = center.gy * GRID_SIZE + center.gx;
  blocked[startIdx] = 0;
  dist[startIdx] = 0;

  const queueX = new Int16Array(total);
  const queueY = new Int16Array(total);
  let head = 0;
  let tail = 0;
  queueX[tail] = center.gx;
  queueY[tail] = center.gy;
  tail++;

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1]
  ];

  while (head < tail) {
    const cx = queueX[head];
    const cy = queueY[head];
    head++;
    const cDist = dist[cy * GRID_SIZE + cx];

    for (const [dx, dy] of dirs) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!inGrid(nx, ny)) continue;
      const nIdx = ny * GRID_SIZE + nx;
      if (blocked[nIdx] || dist[nIdx] !== -1) continue;
      if (dx !== 0 && dy !== 0) {
        const b1 = blocked[cy * GRID_SIZE + nx];
        const b2 = blocked[ny * GRID_SIZE + cx];
        if (b1 && b2) continue;
      }
      dist[nIdx] = cDist + 1;
      queueX[tail] = nx;
      queueY[tail] = ny;
      tail++;
    }
  }

  for (let gy = 0; gy < GRID_SIZE; gy++) {
    for (let gx = 0; gx < GRID_SIZE; gx++) {
      const idx = gy * GRID_SIZE + gx;
      const dHere = dist[idx];
      if (dHere <= 0) {
        const wp = gridToWorld(gx, gy);
        const len = Math.hypot(wp.x, wp.y);
        if (len > 1) {
          flowX[idx] = -wp.x / len;
          flowY[idx] = -wp.y / len;
        }
        continue;
      }

      let bestDx = 0;
      let bestDy = 0;
      let bestDist = dHere;
      for (const [dx, dy] of dirs) {
        const nx = gx + dx;
        const ny = gy + dy;
        if (!inGrid(nx, ny)) continue;
        const nd = dist[ny * GRID_SIZE + nx];
        if (nd !== -1 && nd < bestDist) {
          bestDist = nd;
          bestDx = dx;
          bestDy = dy;
        }
      }
      const len = Math.hypot(bestDx, bestDy);
      if (len > 0) {
        flowX[idx] = bestDx / len;
        flowY[idx] = bestDy / len;
      }
    }
  }

  return {
    cols: GRID_SIZE,
    rows: GRID_SIZE,
    cellSize: GRID_CELL_SIZE,
    originX: GRID_ORIGIN,
    originY: GRID_ORIGIN,
    blocked,
    dist,
    flowX,
    flowY
  };
}

export function sampleFlowField(navGrid: NavGrid, x: number, y: number): Vec2 {
  const gx = Math.floor((x - navGrid.originX) / navGrid.cellSize);
  const gy = Math.floor((y - navGrid.originY) / navGrid.cellSize);
  if (gx >= 0 && gx < navGrid.cols && gy >= 0 && gy < navGrid.rows) {
    const idx = gy * navGrid.cols + gx;
    const fx = navGrid.flowX[idx];
    const fy = navGrid.flowY[idx];
    if (fx * fx + fy * fy > 0.01) {
      return { x: fx, y: fy };
    }
  }
  const len = Math.hypot(x, y);
  if (len < 1e-4) return { x: 0, y: 0 };
  return { x: -x / len, y: -y / len };
}

export function isCellReachable(navGrid: NavGrid, x: number, y: number): boolean {
  const gx = Math.floor((x - navGrid.originX) / navGrid.cellSize);
  const gy = Math.floor((y - navGrid.originY) / navGrid.cellSize);
  if (gx < 0 || gx >= navGrid.cols || gy < 0 || gy >= navGrid.rows) return false;
  return navGrid.dist[gy * navGrid.cols + gx] >= 0;
}

export function generateDynamicMap(
  runSeed: number,
  day: number,
  prevBiome?: BiomeId
): MapData {
  const seed = hashSeed(runSeed, day * 7919 + 17);
  const rng = mulberry32(seed);

  const allBiomes = getAllBiomes();
  const biomePool = prevBiome ? allBiomes.filter((b) => b.id !== prevBiome) : allBiomes;
  const biome = getBiomeDef(pick(rng, biomePool.length > 0 ? biomePool : allBiomes).id);

  const coreElements = getCoreElements();
  const portalCount = Math.min(6, 3 + Math.floor((day - 1) / 2));
  const baseAngle = randRange(rng, 0, Math.PI * 2);
  const portals: SpawnPortal[] = [];
  const shuffledElements = shuffle(rng, coreElements);

  for (let i = 0; i < portalCount; i++) {
    const angle =
      baseAngle + (i / portalCount) * Math.PI * 2 + randRange(rng, -0.22, 0.22);
    const radius = randRange(rng, 1020, 1110);
    const primaryEl =
      i < biome.preferredElements.length
        ? biome.preferredElements[i]
        : shuffledElements[i % shuffledElements.length];
    const secondaryEl = shuffledElements[(i + 2) % shuffledElements.length];
    portals.push({
      id: `portal-${day}-${i}`,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      elements: primaryEl === secondaryEl ? [primaryEl] : [primaryEl, secondaryEl],
      active: false
    });
  }

  const roads: Vec2[][] = [];
  for (const portal of portals) {
    const pAngle = Math.atan2(portal.y, portal.x);
    const pDist = Math.hypot(portal.x, portal.y);
    const pts: Vec2[] = [];
    const steps = 6;
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      const r = 190 + (pDist - 210) * t;
      const sway = s === 0 || s === steps ? 0 : Math.sin(t * Math.PI * 2) * randRange(rng, -95, 95);
      const perp = pAngle + Math.PI / 2;
      pts.push({
        x: Math.cos(pAngle) * r + Math.cos(perp) * sway,
        y: Math.sin(pAngle) * r + Math.sin(perp) * sway
      });
    }
    roads.push(pts);
  }

  const groundPatches: GroundPatch[] = [];
  for (let i = 0; i < 42; i++) {
    const angle = randRange(rng, 0, Math.PI * 2);
    const r = randRange(rng, 220, WORLD_RADIUS - 80);
    groundPatches.push({
      x: Math.cos(angle) * r,
      y: Math.sin(angle) * r,
      rx: randRange(rng, 55, 130),
      ry: randRange(rng, 40, 100),
      angle: randRange(rng, 0, Math.PI),
      shade: randRange(rng, -0.09, 0.08)
    });
  }

  const obstacles: Obstacle[] = [];
  let obsCounter = 0;

  const canPlaceObstacle = (x: number, y: number, radius: number): boolean => {
    const distFromCenter = Math.hypot(x, y);
    if (distFromCenter < CAMP_SAFE_RADIUS + radius + 24) return false;
    if (distFromCenter > WORLD_RADIUS - radius - 45) return false;
    for (const p of portals) {
      if (Math.hypot(x - p.x, y - p.y) < radius + 115) return false;
    }
    for (const road of roads) {
      if (distToPolyline(x, y, road) < radius + 58) return false;
    }
    for (const existing of obstacles) {
      const minGap = existing.kind === 'pond' || radius > 34 ? 26 : 38;
      if (Math.hypot(x - existing.x, y - existing.y) < radius + existing.radius + minGap) {
        return false;
      }
    }
    return true;
  };

  for (let c = 0; c < biome.clusterCount; c++) {
    const cAngle = randRange(rng, 0, Math.PI * 2);
    const cRadius = randRange(rng, CAMP_SAFE_RADIUS + 140, WORLD_RADIUS - 170);
    const cx = Math.cos(cAngle) * cRadius;
    const cy = Math.sin(cAngle) * cRadius;
    const members = randInt(rng, 2, 5);
    const dominantKind = pickWeightedKind(rng, biome.obstacleWeights);

    for (let m = 0; m < members; m++) {
      const kind = rng() < 0.72 ? dominantKind : pickWeightedKind(rng, biome.obstacleWeights);
      const radius =
        kind === 'pond'
          ? randRange(rng, 44, 68)
          : kind === 'tree'
            ? randRange(rng, 20, 28)
            : kind === 'ruin_wall'
              ? randRange(rng, 24, 34)
              : kind === 'pillar'
                ? randRange(rng, 18, 24)
                : randRange(rng, 22, 32);
      const height =
        kind === 'pond'
          ? 0
          : kind === 'tree'
            ? randRange(rng, 72, 106)
            : kind === 'pillar'
              ? randRange(rng, 68, 92)
              : kind === 'ruin_wall'
                ? randRange(rng, 48, 66)
                : randRange(rng, 32, 54);

      for (let attempt = 0; attempt < 10; attempt++) {
        const ox = cx + randRange(rng, -biome.clusterSpread, biome.clusterSpread);
        const oy = cy + randRange(rng, -biome.clusterSpread, biome.clusterSpread);
        if (canPlaceObstacle(ox, oy, radius)) {
          obstacles.push({
            id: `obs-${day}-${obsCounter++}`,
            kind,
            x: ox,
            y: oy,
            radius,
            height,
            variant: randInt(rng, 0, 2)
          });
          break;
        }
      }
    }
  }

  for (let i = 0; i < 18; i++) {
    const angle = randRange(rng, 0, Math.PI * 2);
    const dist = randRange(rng, CAMP_SAFE_RADIUS + 85, WORLD_RADIUS - 120);
    const x = Math.cos(angle) * dist;
    const y = Math.sin(angle) * dist;
    const kind = pickWeightedKind(rng, biome.obstacleWeights);
    const radius = kind === 'pond' ? 46 : kind === 'tree' ? 23 : 22;
    const height = kind === 'pond' ? 0 : kind === 'tree' ? 84 : kind === 'pillar' ? 76 : 44;
    if (canPlaceObstacle(x, y, radius)) {
      obstacles.push({
        id: `obs-${day}-${obsCounter++}`,
        kind,
        x,
        y,
        radius,
        height,
        variant: randInt(rng, 0, 2)
      });
    }
  }

  let navGrid = buildNavGrid(obstacles, WORLD_RADIUS);
  let repaired = false;
  for (const portal of portals) {
    if (!isCellReachable(navGrid, portal.x, portal.y)) {
      repaired = true;
      for (let i = obstacles.length - 1; i >= 0; i--) {
        const obs = obstacles[i];
        if (distToSegment(obs.x, obs.y, 0, 0, portal.x, portal.y) < obs.radius + 70) {
          obstacles.splice(i, 1);
        }
      }
    }
  }
  if (repaired) {
    navGrid = buildNavGrid(obstacles, WORLD_RADIUS);
  }

  const findOpenReachableSpot = (
    minR: number,
    maxR: number,
    pad: number,
    minGapFrom: Vec2[],
    gapDist: number
  ): Vec2 | null => {
    for (let attempt = 0; attempt < 80; attempt++) {
      const angle = randRange(rng, 0, Math.PI * 2);
      const r = randRange(rng, minR, maxR);
      const x = Math.cos(angle) * r;
      const y = Math.sin(angle) * r;
      if (!isCellReachable(navGrid, x, y)) continue;
      let ok = true;
      for (const obs of obstacles) {
        if (Math.hypot(x - obs.x, y - obs.y) < obs.radius + pad) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const other of minGapFrom) {
        if (Math.hypot(x - other.x, y - other.y) < gapDist) {
          ok = false;
          break;
        }
      }
      if (ok) return { x, y };
    }
    const fallbackAngle = randRange(rng, 0, Math.PI * 2);
    return {
      x: Math.cos(fallbackAngle) * (CAMP_SAFE_RADIUS + 45),
      y: Math.sin(fallbackAngle) * (CAMP_SAFE_RADIUS + 45)
    };
  };

  const shrines: Shrine[] = [];
  const placedPoints: Vec2[] = [];
  const shrineElements = shuffle(rng, coreElements);
  for (let i = 0; i < Math.min(2, shrineElements.length); i++) {
    const spot = findOpenReachableSpot(390, 820, 48, placedPoints, 380);
    if (!spot) continue;
    placedPoints.push(spot);
    const el = shrineElements[i];
    const elName = el[0].toUpperCase() + el.slice(1);
    shrines.push({
      id: `shrine-${day}-${i}`,
      element: el,
      x: spot.x,
      y: spot.y,
      radius: 34,
      progress: 0,
      captured: false,
      buffLabel: `+25% ${elName} DMG · +10% SPD`,
      guarded: day >= 2 && i === 1,
      guardiansSpawned: false
    });
  }

  // Place 1 interactive or combat Day Event per day
  const dayEvents: DayEvent[] = [];
  const eventKinds: DayEventKind[] = ['blessing_altar', 'merchant', 'elite_cache', 'wounded_ally'];
  const evKind = eventKinds[(day - 1 + Math.floor(rng() * eventKinds.length)) % eventKinds.length];
  const evSpot = findOpenReachableSpot(360, 780, 44, placedPoints, 240);
  if (evSpot) {
    placedPoints.push(evSpot);
    if (evKind === 'merchant') {
      dayEvents.push({
        id: `event-${day}-0`,
        kind: 'merchant',
        x: evSpot.x,
        y: evSpot.y,
        radius: 30,
        title: 'Wandering Peddler',
        description: 'A hooded trader offers wares before nightfall.',
        options: [
          {
            id: 'buy_relic',
            label: 'Buy Mystery Relic',
            desc: 'Gain a random unowned Relic.',
            costTimber: 20,
            costEssence: 15
          },
          {
            id: 'trade_essence',
            label: 'Trade Timber for Essence',
            desc: 'Gain +30 Essence.',
            costTimber: 20
          },
          { id: 'leave', label: 'Leave', desc: 'Save your resources.' }
        ],
        resolved: false
      });
    } else if (evKind === 'blessing_altar') {
      dayEvents.push({
        id: `event-${day}-0`,
        kind: 'blessing_altar',
        x: evSpot.x,
        y: evSpot.y,
        radius: 30,
        title: 'Ancient Altar',
        description: 'Choose a blessing for the coming night.',
        options: [
          { id: 'wrath', label: 'Altar of Wrath', desc: 'Squad deals +20% DMG tonight.' },
          { id: 'aegis', label: 'Altar of Aegis', desc: '+45 Camp Shield and +35 Trainer HP.' }
        ],
        resolved: false
      });
    } else if (evKind === 'wounded_ally') {
      dayEvents.push({
        id: `event-${day}-0`,
        kind: 'wounded_ally',
        x: evSpot.x,
        y: evSpot.y,
        radius: 30,
        title: 'Wounded Wild Spirit',
        description: 'An exhausted spirit collapses along the trail.',
        options: [
          {
            id: 'aid',
            label: 'Restore with Essence',
            desc: 'Full squad heal & +40% Burst charge.',
            costEssence: 15
          },
          {
            id: 'salvage',
            label: 'Gather Nearby Supplies',
            desc: '+25 Timber & +15 Essence.'
          }
        ],
        resolved: false
      });
    } else {
      dayEvents.push({
        id: `event-${day}-0`,
        kind: 'elite_cache',
        x: evSpot.x,
        y: evSpot.y,
        radius: 30,
        title: 'Guarded Supply Cache',
        description: 'Ambushed cache! +30 Timber & +25 Essence.',
        options: [],
        resolved: false
      });
    }
  }

  const pickups: Pickup[] = [];
  const pickupKinds: Pickup['kind'][] = [
    'timber',
    'timber',
    'timber',
    'timber',
    'timber',
    'berry',
    'berry',
    'charge',
    'charge'
  ];
  for (let i = 0; i < pickupKinds.length; i++) {
    const spot = findOpenReachableSpot(290, 880, 32, placedPoints, 130);
    if (!spot) continue;
    placedPoints.push(spot);
    pickups.push({
      id: `pickup-${day}-${i}`,
      kind: pickupKinds[i],
      x: spot.x,
      y: spot.y,
      radius: 20,
      collected: false,
      bobPhase: randRange(rng, 0, Math.PI * 2)
    });
  }

  return {
    seed,
    day,
    biome: biome.id,
    biomeName: biome.name,
    worldRadius: WORLD_RADIUS,
    obstacles,
    groundPatches,
    roads,
    portals,
    pickups,
    shrines,
    dayEvents,
    navGrid
  };
}
