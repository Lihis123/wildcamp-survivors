import { describe, expect, it } from 'vitest';
import type { CompanionInstance, EnemyInstance, PlayerState } from '../../engine/types';
import {
  computeCompanionAnimPose,
  computeEnemyAnimPose,
  computePlayerAnimPose,
  hashEntityPhase
} from '../animation';

function makePlayer(overrides: Partial<PlayerState> = {}): PlayerState {
  return {
    id: 'p1',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    radius: 14,
    height: 36,
    hp: 100,
    maxHp: 100,
    speed: 180,
    facing: 0,
    walkPhase: 0,
    invulnTimer: 0,
    hitFlash: 0,
    dashTimer: 0,
    dashCooldown: 0,
    dashMaxCooldown: 2.4,
    dashDirX: 1,
    dashDirY: 0,
    statuses: [],
    ...overrides
  };
}

function makeCompanion(overrides: Partial<CompanionInstance> = {}): CompanionInstance {
  return {
    id: 'c1',
    speciesId: 'emberkit',
    element: 'fire',
    role: 'striker',
    level: 1,
    stage: 1,
    formName: 'Emberkit',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    radius: 12,
    height: 24,
    hp: 60,
    maxHp: 60,
    attackCooldown: 0,
    fainted: false,
    reviveTimer: 0,
    facing: 0,
    walkPhase: 0,
    hitFlash: 0,
    attackAnim: 0,
    targetId: null,
    statuses: [],
    ...overrides
  };
}

function makeEnemy(overrides: Partial<EnemyInstance> = {}): EnemyInstance {
  return {
    id: 'e1',
    archetype: 'swarmer',
    element: 'neutral',
    name: 'Swarmer',
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    radius: 12,
    height: 22,
    hp: 30,
    maxHp: 30,
    speed: 100,
    damage: 8,
    attackRange: 24,
    attackCooldown: 0,
    attackWindupTimer: 0,
    attackWindupDuration: 0,
    windupTargetKind: null,
    windupTargetId: null,
    windupOriginX: 0,
    windupOriginY: 0,
    facing: 0,
    walkPhase: 0,
    hitFlash: 0,
    statuses: [],
    stateTimer: 0,
    chargeDir: null,
    chargeWindup: 0,
    chargeHitIds: [],
    affixes: [],
    isBoss: false,
    shield: 0,
    maxShield: 0,
    specialTimer: 0,
    ...overrides
  } as EnemyInstance;
}

describe('Procedural 2.5D unit animations', () => {
  it('computes deterministic phase offsets in [0, 2π)', () => {
    const a = hashEntityPhase('enemy-42');
    const b = hashEntityPhase('enemy-42');
    const c = hashEntityPhase('enemy-43');
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(Math.PI * 2);
    expect(hashEntityPhase(undefined)).toBe(0);
  });

  it('computes player poses for idle, walk, dash, hit recoil, downed, and reducedMotion', () => {
    const idle = computePlayerAnimPose(makePlayer(), 1.2, 1, false);
    expect(idle.state).toBe('idle');
    expect(idle.rotation).toBe(0);

    const walk = computePlayerAnimPose(makePlayer({ vx: 120, walkPhase: Math.PI / 2 }), 1.2, 1, false);
    expect(walk.state).toBe('walk');
    expect(walk.rotation).toBeGreaterThan(0);
    expect(walk.scaleY).toBeGreaterThan(1);

    const dash = computePlayerAnimPose(makePlayer({ dashTimer: 0.09 }), 1.2, -1, false);
    expect(dash.state).toBe('dash');
    expect(dash.animProgress).toBeCloseTo(0.5, 3);
    expect(dash.scaleX).toBeGreaterThan(1.1);
    expect(dash.rotation).toBeLessThan(0);

    const hit = computePlayerAnimPose(makePlayer({ hitFlash: 0.22 }), 1.2, 1, false);
    expect(hit.rotation).toBeLessThan(0);
    expect(hit.scaleX).toBeGreaterThan(idle.scaleX);
    expect(hit.scaleY).toBeLessThan(idle.scaleY);

    const downed = computePlayerAnimPose(makePlayer({ downed: true }), 1.2, 1, false);
    expect(downed.state).toBe('idle');
    expect(downed.rotation).toBeGreaterThan(0);

    const rmWalk = computePlayerAnimPose(makePlayer({ vx: 120, walkPhase: 1 }), 1.2, 1, true);
    expect(rmWalk.rotation).toBe(0);
    expect(rmWalk.scaleX).toBe(1);
    expect(rmWalk.scaleY).toBe(1);

    const rmDash = computePlayerAnimPose(makePlayer({ dashTimer: 0.09 }), 1.2, 1, true);
    expect(rmDash.rotation).toBe(0);
    expect(rmDash.scaleX).toBeCloseTo(1.06, 3);
  });

  it('computes companion poses for idle, walk, attack lunge, hit recoil, fainted, and reducedMotion', () => {
    const idle = computeCompanionAnimPose(makeCompanion(), 0.5, 1, false);
    expect(idle.state).toBe('idle');

    const walk = computeCompanionAnimPose(makeCompanion({ vy: 80, walkPhase: Math.PI / 2 }), 0.5, 1, false);
    expect(walk.state).toBe('walk');
    expect(walk.rotation).toBeGreaterThan(0);

    const attack = computeCompanionAnimPose(makeCompanion({ attackAnim: 0.11 }), 0.5, 1, false);
    expect(attack.state).toBe('attack');
    expect(attack.animProgress).toBeCloseTo(0.5, 3);
    expect(attack.offsetX).toBeGreaterThan(4);
    expect(attack.rotation).toBeGreaterThan(0);

    const hit = computeCompanionAnimPose(makeCompanion({ hitFlash: 0.16 }), 0.5, 1, false);
    expect(hit.rotation).toBeLessThan(0);

    const fainted = computeCompanionAnimPose(makeCompanion({ fainted: true }), 0.5, -1, false);
    expect(fainted.state).toBe('idle');
    expect(fainted.rotation).toBeLessThan(0);

    const rmAttack = computeCompanionAnimPose(makeCompanion({ attackAnim: 0.11 }), 0.5, 1, true);
    expect(rmAttack.rotation).toBe(0);
    expect(rmAttack.offsetX).toBe(0);
    expect(rmAttack.scaleX).toBeGreaterThan(1);
  });

  it('computes enemy poses for idle, walk, boss weight, windup coil, charger lunge, and hit recoil', () => {
    const idle = computeEnemyAnimPose(makeEnemy(), 0.5, 1, false);
    expect(idle.state).toBe('idle');

    const normalWalk = computeEnemyAnimPose(makeEnemy({ vx: 90, walkPhase: Math.PI / 2 }), 0.5, 1, false);
    const bossWalk = computeEnemyAnimPose(
      makeEnemy({ vx: 90, walkPhase: Math.PI / 2, isBoss: true }),
      0.5,
      1,
      false
    );
    expect(normalWalk.state).toBe('walk');
    expect(bossWalk.state).toBe('walk');
    expect(Math.abs(bossWalk.rotation)).toBeLessThan(Math.abs(normalWalk.rotation));

    const windup = computeEnemyAnimPose(
      makeEnemy({ attackWindupTimer: 0.25, attackWindupDuration: 0.5 }),
      0.5,
      1,
      false
    );
    expect(windup.state).toBe('attack');
    expect(windup.animProgress).toBeCloseTo(0.5, 3);
    expect(windup.scaleX).toBeGreaterThan(1);
    expect(windup.scaleY).toBeLessThan(1);

    const chargeWindup = computeEnemyAnimPose(
      makeEnemy({ chargeDir: { x: 1, y: 0 }, chargeWindup: 0.2 }),
      0.5,
      1,
      false
    );
    expect(chargeWindup.state).toBe('attack');

    const chargeLunge = computeEnemyAnimPose(
      makeEnemy({ chargeDir: { x: 1, y: 0 }, chargeWindup: 0, walkPhase: 2 }),
      0.5,
      1,
      false
    );
    expect(chargeLunge.state).toBe('dash');
    expect(chargeLunge.scaleX).toBeGreaterThan(1.1);

    const normalHit = computeEnemyAnimPose(makeEnemy({ hitFlash: 0.14 }), 0.5, 1, false);
    const bossHit = computeEnemyAnimPose(makeEnemy({ hitFlash: 0.14, isBoss: true }), 0.5, 1, false);
    expect(Math.abs(bossHit.rotation)).toBeLessThan(Math.abs(normalHit.rotation));

    const rmWindup = computeEnemyAnimPose(
      makeEnemy({ attackWindupTimer: 0.25, attackWindupDuration: 0.5 }),
      0.5,
      1,
      true
    );
    expect(rmWindup.rotation).toBe(0);
  });
});
