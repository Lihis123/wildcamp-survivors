import type { FloatingText, Particle, Projectile, VisualEffect } from './types';

export class ObjectPool<T> {
  private items: T[] = [];
  readonly maxSize: number;
  private factory: () => T;

  constructor(factory: () => T, maxSize = 256) {
    this.factory = factory;
    this.maxSize = maxSize;
  }

  get size(): number {
    return this.items.length;
  }

  acquire(): T {
    const recycled = this.items.pop();
    return recycled !== undefined ? recycled : this.factory();
  }

  release(item: T): void {
    if (this.items.length < this.maxSize) {
      this.items.push(item);
    }
  }

  clear(): void {
    this.items.length = 0;
  }
}

const particlePool = new ObjectPool<Particle>(
  () => ({
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    size: 3,
    color: '#ffffff',
    life: 0,
    maxLife: 0.4
  }),
  256
);

const floatingTextPool = new ObjectPool<FloatingText>(
  () => ({
    id: '',
    text: '',
    x: 0,
    y: 0,
    z: 0,
    color: '#ffffff',
    scale: 1,
    life: 0,
    maxLife: 0.75,
    priority: 'normal',
    sourceKey: undefined,
    accumulatedAmount: undefined
  }),
  128
);

const effectPool = new ObjectPool<VisualEffect>(
  () => ({
    id: '',
    kind: 'ring',
    x: 0,
    y: 0,
    z: 0,
    targetX: undefined,
    targetY: undefined,
    color: '#ffffff',
    radius: 20,
    life: 0,
    maxLife: 0.3
  }),
  160
);

const projectilePool = new ObjectPool<Projectile>(
  () => ({
    id: '',
    owner: 'companion',
    sourceId: undefined,
    sourceSpeciesId: undefined,
    element: 'neutral',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    gravity: 0,
    radius: 8,
    damage: 1,
    pierce: 0,
    hitIds: [],
    life: 0,
    maxLife: 1,
    splashRadius: 0,
    statusSpec: undefined,
    onLandZone: undefined,
    color: '#ffffff'
  }),
  200
);

export function acquireParticle(
  x: number,
  y: number,
  z: number,
  vx: number,
  vy: number,
  vz: number,
  size: number,
  color: string,
  life: number
): Particle {
  const p = particlePool.acquire();
  p.x = x;
  p.y = y;
  p.z = z;
  p.vx = vx;
  p.vy = vy;
  p.vz = vz;
  p.size = size;
  p.color = color;
  p.life = life;
  p.maxLife = life;
  return p;
}

export function releaseParticle(p: Particle): void {
  particlePool.release(p);
}

export function acquireFloatingText(fields: FloatingText): FloatingText {
  const ft = floatingTextPool.acquire();
  ft.id = fields.id;
  ft.text = fields.text;
  ft.x = fields.x;
  ft.y = fields.y;
  ft.z = fields.z;
  ft.color = fields.color;
  ft.scale = fields.scale;
  ft.life = fields.life;
  ft.maxLife = fields.maxLife;
  ft.priority = fields.priority;
  ft.sourceKey = fields.sourceKey;
  ft.accumulatedAmount = fields.accumulatedAmount;
  return ft;
}

export function releaseFloatingText(ft: FloatingText): void {
  ft.sourceKey = undefined;
  ft.accumulatedAmount = undefined;
  floatingTextPool.release(ft);
}

export function acquireEffect(fields: VisualEffect): VisualEffect {
  const fx = effectPool.acquire();
  fx.id = fields.id;
  fx.kind = fields.kind;
  fx.x = fields.x;
  fx.y = fields.y;
  fx.z = fields.z;
  fx.targetX = fields.targetX;
  fx.targetY = fields.targetY;
  fx.color = fields.color;
  fx.radius = fields.radius;
  fx.life = fields.life;
  fx.maxLife = fields.maxLife;
  return fx;
}

export function releaseEffect(fx: VisualEffect): void {
  fx.targetX = undefined;
  fx.targetY = undefined;
  effectPool.release(fx);
}

export function acquireProjectile(fields: Projectile): Projectile {
  const p = projectilePool.acquire();
  p.id = fields.id;
  p.owner = fields.owner;
  p.sourceId = fields.sourceId;
  p.sourceSpeciesId = fields.sourceSpeciesId;
  p.element = fields.element;
  p.x = fields.x;
  p.y = fields.y;
  p.z = fields.z;
  p.vx = fields.vx;
  p.vy = fields.vy;
  p.vz = fields.vz;
  p.gravity = fields.gravity;
  p.radius = fields.radius;
  p.damage = fields.damage;
  p.pierce = fields.pierce;
  p.hitIds.length = 0;
  p.life = fields.life;
  p.maxLife = fields.maxLife;
  p.splashRadius = fields.splashRadius;
  p.statusSpec = fields.statusSpec;
  p.onLandZone = fields.onLandZone;
  p.color = fields.color;
  return p;
}

export function releaseProjectile(p: Projectile): void {
  p.hitIds.length = 0;
  p.statusSpec = undefined;
  p.onLandZone = undefined;
  p.sourceId = undefined;
  p.sourceSpeciesId = undefined;
  projectilePool.release(p);
}

export function getPoolStats() {
  return {
    particles: particlePool.size,
    floatingTexts: floatingTextPool.size,
    effects: effectPool.size,
    projectiles: projectilePool.size
  };
}
