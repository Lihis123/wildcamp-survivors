import { hashSeed, mulberry32 } from '../engine/rng';
import type { BiomeId, MapData, Vec2 } from '../engine/types';
import { assetManager, type AssetManager } from './assets';
import { GROUND_TILT } from './projection';
import { smoothPolyline } from './terrain';

export type CampDressingPropKind = 'bench' | 'woodpile' | 'barrel' | 'bedroll';

export interface CampDressingProp {
  id: string;
  kind: CampDressingPropKind;
  x: number;
  y: number;
  height: number;
  flip: boolean;
}

const CAMP_DRESSING_SLOTS: readonly CampDressingProp[] = [
  { id: 'prop-bench-sw', kind: 'bench', x: -56, y: 56, height: 28, flip: false },
  { id: 'prop-bench-se', kind: 'bench', x: 64, y: 46, height: 28, flip: true },
  { id: 'prop-woodpile-nw', kind: 'woodpile', x: -102, y: 18, height: 36, flip: false },
  { id: 'prop-barrel-ne', kind: 'barrel', x: 132, y: -20, height: 36, flip: false },
  { id: 'prop-bedroll-nw', kind: 'bedroll', x: -72, y: -44, height: 26, flip: false }
];

function pointToSegDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / lenSq));
  return Math.hypot(px - (ax + t * abx), py - (ay + t * aby));
}

export function buildCampDressingProps(roads: readonly Vec2[][]): CampDressingProp[] {
  return CAMP_DRESSING_SLOTS.filter((slot) => {
    for (const road of roads) {
      if (road.length === 0) continue;
      const first = road[0];
      if (pointToSegDist(slot.x, slot.y, 0, 0, first.x, first.y) < 24) {
        return false;
      }
      if (road.length >= 2 && pointToSegDist(slot.x, slot.y, first.x, first.y, road[1].x, road[1].y) < 24) {
        return false;
      }
    }
    return true;
  }).map((slot) => ({ ...slot }));
}

export function drawCampDressingProp25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  prop: CampDressingProp,
  zoom: number,
  assets: AssetManager = assetManager
): void {
  const spec = assets.resolveCampPropSprite(prop.kind);
  assets.drawSprite25D(ctx, spec, sx, sy, prop.height * zoom, prop.flip);
}

const SCENIC_SPRITE_META: Record<ScenicPropKind, { key: string; height: number }> = {
  fern: { key: 'fern', height: 28 },
  wildflowers: { key: 'wildflowers', height: 26 },
  log: { key: 'log', height: 30 },
  stump: { key: 'stump', height: 32 },
  mushrooms: { key: 'mushrooms', height: 26 },
  cattails: { key: 'cattails', height: 38 },
  bog_shrooms: { key: 'bog_shrooms', height: 28 },
  obsidian_shards: { key: 'obsidian', height: 36 },
  cinder_vent: { key: 'cinder', height: 30 },
  charred_ribs: { key: 'obsidian', height: 30 },
  heather: { key: 'heather', height: 28 },
  cairn: { key: 'cairn', height: 34 },
  tussock: { key: 'fern', height: 24 },
  ruin_stump: { key: 'ruin_stump', height: 36 },
  rune_tablet: { key: 'ruin_stump', height: 36 },
  vine_bush: { key: 'fern', height: 30 }
};

export type ScenicPropKind =
  | 'fern'
  | 'log'
  | 'stump'
  | 'mushrooms'
  | 'wildflowers'
  | 'cattails'
  | 'bog_shrooms'
  | 'cinder_vent'
  | 'obsidian_shards'
  | 'charred_ribs'
  | 'heather'
  | 'cairn'
  | 'tussock'
  | 'ruin_stump'
  | 'rune_tablet'
  | 'vine_bush';

export interface ScenicProp {
  id: number;
  kind: ScenicPropKind;
  x: number;
  y: number;
  scale: number;
  flip: boolean;
  variant: number;
  swayPhase: number;
}

export interface CampWallSegment {
  id: string;
  x: number;
  y: number;
  angle: number;
  hasTorch: boolean;
}

const SWAYING_KINDS = new Set<ScenicPropKind>([
  'fern',
  'wildflowers',
  'cattails',
  'heather',
  'tussock',
  'vine_bush'
]);

const BIOME_SCENIC_WEIGHTS: Record<
  string,
  ReadonlyArray<{ kind: ScenicPropKind; weight: number }>
> = {
  woodland: [
    { kind: 'fern', weight: 36 },
    { kind: 'wildflowers', weight: 28 },
    { kind: 'mushrooms', weight: 18 },
    { kind: 'log', weight: 9 },
    { kind: 'stump', weight: 9 }
  ],
  fen: [
    { kind: 'cattails', weight: 32 },
    { kind: 'fern', weight: 28 },
    { kind: 'bog_shrooms', weight: 22 },
    { kind: 'log', weight: 9 },
    { kind: 'stump', weight: 9 }
  ],
  ashen: [
    { kind: 'obsidian_shards', weight: 34 },
    { kind: 'cinder_vent', weight: 28 },
    { kind: 'charred_ribs', weight: 18 },
    { kind: 'stump', weight: 20 }
  ],
  highlands: [
    { kind: 'heather', weight: 34 },
    { kind: 'tussock', weight: 28 },
    { kind: 'cairn', weight: 18 },
    { kind: 'fern', weight: 20 }
  ],
  ruins: [
    { kind: 'ruin_stump', weight: 24 },
    { kind: 'rune_tablet', weight: 16 },
    { kind: 'vine_bush', weight: 26 },
    { kind: 'fern', weight: 20 },
    { kind: 'mushrooms', weight: 14 }
  ]
};

function pickScenicKind(rng: () => number, biome: BiomeId): ScenicPropKind {
  const table = BIOME_SCENIC_WEIGHTS[biome] ?? BIOME_SCENIC_WEIGHTS.woodland;
  let total = 0;
  for (const row of table) total += row.weight;
  let roll = rng() * total;
  for (const row of table) {
    roll -= row.weight;
    if (roll <= 0) return row.kind;
  }
  return table[0].kind;
}

export function generateScenicProps(map: MapData, campSafeRadius: number): ScenicProp[] {
  const rng = mulberry32(hashSeed(map.seed, 17321));
  const props: ScenicProp[] = [];
  let nextId = 0;

  const isValidSpot = (x: number, y: number, minObstacleGap: number): boolean => {
    const r = Math.hypot(x, y);
    if (r < campSafeRadius + 24) return false;
    if (r > map.worldRadius - 55) return false;
    for (const obs of map.obstacles) {
      const gap = obs.kind === 'pond' ? obs.radius + 14 : obs.radius + minObstacleGap;
      if (Math.hypot(x - obs.x, y - obs.y) < gap) return false;
    }
    return true;
  };

  // 1. ~32 roadside accent props framing the smoothed roads
  const roadTarget = 32;
  if (map.roads.length > 0) {
    const smoothed = map.roads
      .filter((r) => r.length >= 2)
      .map((r) => smoothPolyline(r, 4));
    let attempts = 0;
    while (props.length < roadTarget && attempts < roadTarget * 7 && smoothed.length > 0) {
      attempts++;
      const road = smoothed[Math.floor(rng() * smoothed.length)];
      const idx = 1 + Math.floor(rng() * Math.max(1, road.length - 2));
      const a = road[Math.max(0, idx - 1)];
      const b = road[Math.min(road.length - 1, idx + 1)];
      const nx = -(b.y - a.y);
      const ny = b.x - a.x;
      const len = Math.hypot(nx, ny);
      if (len < 1e-3) continue;
      const side = rng() > 0.5 ? 1 : -1;
      const dist = 28 + rng() * 32;
      const x = a.x + (nx / len) * side * dist;
      const y = a.y + (ny / len) * side * dist;
      if (!isValidSpot(x, y, 24)) continue;
      props.push({
        id: nextId++,
        kind: pickScenicKind(rng, map.biome),
        x,
        y,
        scale: 0.85 + rng() * 0.36,
        flip: rng() > 0.5,
        variant: Math.floor(rng() * 3),
        swayPhase: rng() * Math.PI * 2
      });
    }
  }

  // 2. Curated wilderness props filling empty expanses (115 total)
  const totalTarget = 115;
  let attempts = 0;
  const minR = campSafeRadius + 24;
  const maxR = Math.max(minR + 80, map.worldRadius - 55);
  while (props.length < totalTarget && attempts < 900) {
    attempts++;
    const angle = rng() * Math.PI * 2;
    const t = rng();
    const r = Math.sqrt(t * (maxR * maxR - minR * minR) + minR * minR);
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (!isValidSpot(x, y, 30)) continue;

    // Gentle spacing check so props cluster naturally without piling identically on one pixel
    let tooClose = false;
    for (let i = Math.max(0, props.length - 50); i < props.length; i++) {
      if (Math.hypot(x - props[i].x, y - props[i].y) < 46) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    props.push({
      id: nextId++,
      kind: pickScenicKind(rng, map.biome),
      x,
      y,
      scale: 0.84 + rng() * 0.38,
      flip: rng() > 0.5,
      variant: Math.floor(rng() * 3),
      swayPhase: rng() * Math.PI * 2
    });
  }

  return props;
}

function angularDistance(a: number, b: number): number {
  let d = (a - b) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Generates curved perimeter timber palisade wall segments around `r = 192` when
 * `palisadeLevel >= 1`, automatically leaving clean open road gateways (`±0.24 rad`).
 */
export function buildCampPerimeterPalisade(
  roads: readonly Vec2[][],
  palisadeLevel: number
): CampWallSegment[] {
  if (palisadeLevel < 1) return [];

  const roadAngles: number[] = [];
  for (const road of roads) {
    if (road.length === 0) continue;
    roadAngles.push(Math.atan2(road[0].y, road[0].x));
  }

  const radius = 192;
  const totalSlots = 28;
  const gateClearance = 0.24;
  const slotStep = (Math.PI * 2) / totalSlots;
  const raw: { angle: number; idx: number }[] = [];

  for (let i = 0; i < totalSlots; i++) {
    const angle = -Math.PI + (i + 0.5) * slotStep;
    let inGateway = false;
    for (const rAng of roadAngles) {
      if (angularDistance(angle, rAng) < gateClearance) {
        inGateway = true;
        break;
      }
    }
    if (!inGateway) {
      raw.push({ angle, idx: i });
    }
  }

  const keptIndices = new Set(raw.map((s) => s.idx));
  return raw.map(({ angle, idx }) => {
    const prevKept = keptIndices.has((idx - 1 + totalSlots) % totalSlots);
    const nextKept = keptIndices.has((idx + 1) % totalSlots);
    return {
      id: `wall-${idx}`,
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius,
      angle,
      hasTorch: !prevKept || !nextKept
    };
  });
}

const scenicSpriteCache = new Map<string, HTMLCanvasElement>();

function px(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  g.fillStyle = color;
  g.fillRect(x, y, w, h);
}

export function getScenicPropCanvas(
  kind: ScenicPropKind,
  biome: BiomeId,
  variant: number
): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  const v = ((variant % 3) + 3) % 3;
  const key = `${kind}:${biome}:${v}`;
  const existing = scenicSpriteCache.get(key);
  if (existing) return existing;

  const isWide = kind === 'log' || kind === 'charred_ribs' || kind === 'vine_bush';
  const cw = isWide ? 36 : 26;
  const ch = 26;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d');
  if (!g) return null;

  const outline = '#141918';
  const greenDark = biome === 'fen' ? '#243c32' : biome === 'highlands' ? '#32483c' : '#254228';
  const greenMid = biome === 'fen' ? '#385e4c' : biome === 'highlands' ? '#496654' : '#3d693a';
  const greenHi = biome === 'fen' ? '#58856c' : biome === 'highlands' ? '#6d8d72' : '#63944e';

  switch (kind) {
    case 'fern': {
      px(g, 11, 20, 4, 2, outline);
      // Center frond
      px(g, 12, 10, 2, 11, greenMid);
      px(g, 12, 9, 2, 3, greenHi);
      // Left arched frond
      px(g, 6, 14, 7, 3, greenDark);
      px(g, 5, 13, 6, 2, greenMid);
      px(g, 4, 15, 3, 2, greenMid);
      px(g, 7, 12, 4, 1, greenHi);
      // Right arched frond
      px(g, 13, 14, 7, 3, greenDark);
      px(g, 15, 13, 6, 2, greenMid);
      px(g, 19, 15, 3, 2, greenMid);
      px(g, 15, 12, 4, 1, greenHi);
      // Low front blades
      px(g, 9, 17, 3, 3, greenMid);
      px(g, 14, 17, 3, 3, greenMid);
      px(g, 12, 18, 2, 3, greenHi);
      break;
    }
    case 'wildflowers': {
      const petal = v === 0 ? '#e8e0b8' : v === 1 ? '#e6c25e' : '#b89ed6';
      const petalHi = v === 0 ? '#fffbe6' : v === 1 ? '#fff0a3' : '#decbf2';
      px(g, 6, 18, 14, 4, greenDark);
      px(g, 8, 16, 10, 4, greenMid);
      // 3 stems & blossoms
      for (const [bx, by] of [
        [8, 12],
        [13, 9],
        [18, 13]
      ]) {
        px(g, bx, by + 2, 1, 6, greenMid);
        px(g, bx - 1, by, 3, 3, petal);
        px(g, bx, by - 1, 1, 1, petalHi);
        px(g, bx, by + 1, 1, 1, '#c98830');
      }
      break;
    }
    case 'log': {
      // Dark outline & fallen mossy log body
      px(g, 4, 16, 28, 7, outline);
      px(g, 5, 17, 26, 5, '#4c3424');
      px(g, 5, 17, 26, 2, '#6c4b34');
      px(g, 5, 20, 26, 2, '#362418');
      // End-grain cut face
      px(g, 28, 17, 4, 5, '#9e7652');
      px(g, 29, 18, 2, 3, '#7a583b');
      // Moss drape
      px(g, 10, 15, 7, 3, greenDark);
      px(g, 11, 15, 5, 2, greenMid);
      px(g, 12, 15, 3, 1, greenHi);
      px(g, 21, 16, 4, 2, greenMid);
      break;
    }
    case 'stump': {
      px(g, 7, 13, 12, 10, outline);
      px(g, 8, 14, 10, 8, '#4c3424');
      px(g, 8, 14, 4, 8, '#664731');
      // Roots
      px(g, 5, 20, 4, 3, '#362418');
      px(g, 17, 20, 4, 3, '#362418');
      // Cut top ring
      px(g, 8, 12, 10, 4, '#a67e56');
      px(g, 10, 13, 6, 2, '#7d5a3b');
      px(g, 12, 13, 2, 1, '#c49d72');
      // Side moss fleck
      px(g, 8, 19, 3, 2, greenMid);
      break;
    }
    case 'mushrooms': {
      // Twin toadstools
      const capD = v === 0 ? '#782628' : v === 1 ? '#6e4c2e' : '#563c6e';
      const capM = v === 0 ? '#b83c38' : v === 1 ? '#9e6f40' : '#855ea6';
      const capH = v === 0 ? '#de6d5e' : v === 1 ? '#c79b65' : '#b28cd1';
      // Big mushroom
      px(g, 10, 15, 3, 7, '#d6ccb4');
      px(g, 12, 15, 1, 7, '#a89f87');
      px(g, 7, 12, 9, 4, outline);
      px(g, 8, 12, 7, 3, capM);
      px(g, 9, 11, 5, 2, capH);
      px(g, 8, 14, 7, 1, capD);
      px(g, 10, 12, 1, 1, '#f7f0de');
      px(g, 13, 13, 1, 1, '#f7f0de');
      // Small companion mushroom
      px(g, 18, 18, 2, 4, '#d6ccb4');
      px(g, 16, 16, 6, 3, capM);
      px(g, 17, 15, 4, 1, capH);
      break;
    }
    case 'cattails': {
      px(g, 8, 21, 10, 2, '#20332b');
      // Long blades
      px(g, 9, 10, 2, 12, greenMid);
      px(g, 13, 7, 2, 15, greenHi);
      px(g, 17, 11, 2, 11, greenMid);
      // Brown cattail heads
      px(g, 12, 8, 3, 5, '#4c3222');
      px(g, 13, 8, 1, 4, '#6e4932');
      px(g, 16, 12, 3, 4, '#4c3222');
      px(g, 17, 12, 1, 3, '#6e4932');
      break;
    }
    case 'bog_shrooms': {
      px(g, 9, 16, 3, 6, '#7a9e91');
      px(g, 16, 18, 2, 4, '#6e8c81');
      // Faintly bioluminescent teal-green caps
      px(g, 6, 12, 9, 4, '#1b3b36');
      px(g, 7, 12, 7, 3, '#3c8c7e');
      px(g, 8, 11, 5, 2, '#73d4bc');
      px(g, 14, 16, 6, 3, '#32786d');
      px(g, 15, 15, 4, 1, '#68c7b0');
      break;
    }
    case 'cinder_vent': {
      px(g, 6, 18, 14, 5, '#1d1615');
      px(g, 7, 15, 12, 7, '#3a2d2b');
      px(g, 9, 13, 8, 5, '#4c3b38');
      // Glowing ember pit
      px(g, 10, 14, 6, 3, '#9e3218');
      px(g, 11, 14, 4, 2, '#e87628');
      px(g, 12, 14, 2, 1, '#ffd466');
      break;
    }
    case 'obsidian_shards': {
      px(g, 6, 14, 5, 9, '#191418');
      px(g, 7, 11, 3, 12, '#3a3442');
      px(g, 7, 11, 1, 9, '#6e657d');
      px(g, 12, 9, 6, 14, '#191418');
      px(g, 13, 6, 4, 17, '#352f3d');
      px(g, 13, 6, 2, 12, '#625a70');
      px(g, 18, 16, 4, 7, '#29242f');
      px(g, 19, 14, 2, 8, '#534b60');
      break;
    }
    case 'charred_ribs': {
      px(g, 5, 19, 26, 3, '#241c1a');
      for (const rx of [9, 15, 21, 27]) {
        px(g, rx, 11, 2, 9, '#8c8376');
        px(g, rx, 10, 3, 2, '#bab0a0');
        px(g, rx + 1, 14, 1, 6, '#5c544a');
      }
      break;
    }
    case 'heather': {
      px(g, 6, 16, 14, 6, greenDark);
      px(g, 7, 14, 12, 6, greenMid);
      px(g, 8, 12, 3, 3, '#7b5f8c');
      px(g, 12, 11, 3, 3, '#9c7eb0');
      px(g, 16, 13, 3, 3, '#7b5f8c');
      px(g, 10, 14, 2, 2, '#b89ec9');
      px(g, 14, 15, 2, 2, '#9c7eb0');
      break;
    }
    case 'cairn': {
      // Stacked flat highland trail stones
      px(g, 6, 18, 14, 5, outline);
      px(g, 7, 18, 12, 4, '#566366');
      px(g, 7, 18, 10, 2, '#7c8a8c');
      px(g, 8, 13, 10, 5, outline);
      px(g, 9, 13, 8, 4, '#606d70');
      px(g, 9, 13, 6, 2, '#8b999a');
      px(g, 10, 9, 6, 4, outline);
      px(g, 11, 9, 4, 3, '#7c8a8c');
      px(g, 11, 9, 3, 1, '#a6b3b2');
      break;
    }
    case 'tussock': {
      px(g, 7, 19, 12, 3, '#3c4a3a');
      px(g, 7, 13, 2, 7, '#6b7d54');
      px(g, 10, 11, 2, 9, '#859666');
      px(g, 13, 9, 2, 11, '#a3b078');
      px(g, 16, 12, 2, 8, '#7a8a5e');
      px(g, 18, 14, 2, 6, '#6b7d54');
      break;
    }
    case 'ruin_stump': {
      px(g, 6, 11, 14, 12, outline);
      px(g, 7, 12, 12, 10, '#4f5a55');
      px(g, 7, 12, 5, 10, '#6c7872');
      px(g, 7, 10, 12, 4, '#88948d');
      px(g, 14, 14, 3, 5, '#3b4541');
      // Moss cap
      px(g, 7, 10, 5, 3, greenMid);
      px(g, 8, 10, 3, 2, greenHi);
      break;
    }
    case 'rune_tablet': {
      px(g, 8, 7, 10, 16, outline);
      px(g, 9, 8, 8, 14, '#4c5856');
      px(g, 9, 8, 3, 14, '#6b7a76');
      px(g, 10, 7, 6, 2, '#82918c');
      // Glowing carved glyph
      px(g, 12, 11, 2, 1, '#58d6c8');
      px(g, 11, 13, 4, 1, '#58d6c8');
      px(g, 12, 14, 2, 4, '#3aa397');
      px(g, 12, 12, 2, 1, '#b8fff5');
      px(g, 8, 20, 4, 3, greenMid);
      break;
    }
    case 'vine_bush': {
      px(g, 6, 13, 24, 10, outline);
      px(g, 7, 14, 22, 8, greenDark);
      px(g, 8, 12, 20, 8, greenMid);
      px(g, 11, 10, 14, 6, greenMid);
      px(g, 9, 12, 6, 4, greenHi);
      px(g, 17, 11, 6, 4, greenHi);
      px(g, 13, 16, 2, 2, '#c8d6a8');
      px(g, 21, 15, 2, 2, '#c8d6a8');
      break;
    }
  }

  scenicSpriteCache.set(key, c);
  return c;
}

export function drawScenicProp25D(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  prop: ScenicProp,
  zoom: number,
  time: number,
  biome: BiomeId,
  reducedMotion = false,
  assets: AssetManager = assetManager
): void {
  const sway =
    !reducedMotion && SWAYING_KINDS.has(prop.kind)
      ? Math.sin(time * 1.9 + prop.swayPhase) * 0.042
      : 0;

  const meta = SCENIC_SPRITE_META[prop.kind];
  if (meta) {
    const spec = assets.resolveScenicSprite(meta.key, biome);
    if (spec) {
      const targetH = meta.height * prop.scale * zoom;
      // Draw grounded contact shadow before sprite
      ctx.save();
      ctx.fillStyle = 'rgba(10, 14, 14, 0.26)';
      ctx.beginPath();
      ctx.ellipse(sx, sy + 1 * zoom, targetH * 0.46, targetH * 0.46 * GROUND_TILT * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      if (
        assets.drawSprite25D(ctx, spec, sx, sy, targetH, prop.flip, {
          rotation: sway
        })
      ) {
        return;
      }
    }
  }

  const sprite = getScenicPropCanvas(prop.kind, biome, prop.variant);
  if (!sprite) return;

  const drawW = sprite.width * 1.35 * prop.scale * zoom;
  const drawH = sprite.height * 1.35 * prop.scale * zoom;

  ctx.save();
  // Subtle grounded contact shadow
  ctx.fillStyle = 'rgba(10, 14, 14, 0.24)';
  ctx.beginPath();
  ctx.ellipse(sx, sy + 1 * zoom, drawW * 0.42, drawW * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(sx, sy);
  if (sway !== 0) ctx.rotate(sway);
  if (prop.flip) ctx.scale(-1, 1);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(sprite, -drawW * 0.5, -drawH, drawW, drawH);
  ctx.restore();
}
