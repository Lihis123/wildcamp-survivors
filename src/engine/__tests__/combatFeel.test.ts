import { describe, expect, it } from 'vitest';
import { createCompanionInstance } from '../cards';
import { createEnemyInstance } from '../enemies';
import { onGameEvent } from '../events';
import {
  FIXED_DT,
  createEmptyInput,
  createNewGame,
  pickDraftCard,
  startRun,
  stepSimulation
} from '../simulation';

function startNightState(seed = 123) {
  const state = createNewGame(seed);
  startRun(state);
  pickDraftCard(state, state.draftCards[0].id);
  state.phase = 'NIGHT';
  state.map.obstacles = [];
  state.wave.spawnQueue = [
    { delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }
  ];
  return state;
}

describe('Phase 2A combat feel & role mechanics', () => {
  it('#21 Dash grants burst speed, brief invulnerability, cooldown, and emits onDash', () => {
    const state = startNightState(21);
    let dashEvents = 0;
    onGameEvent(state, 'onDash', () => {
      dashEvents += 1;
    });

    const startX = state.player.x;
    const inp = createEmptyInput();
    inp.moveX = 1;
    inp.dashPressed = true;
    stepSimulation(state, inp, FIXED_DT);

    expect(dashEvents).toBe(1);
    expect(state.player.dashTimer).toBeGreaterThan(0);
    expect(state.player.dashCooldown).toBeGreaterThan(0);
    expect(state.player.invulnTimer).toBeGreaterThan(0);
    expect(state.player.x - startX).toBeGreaterThan(8);

    // Re-pressing while on cooldown should not fire again
    const inp2 = createEmptyInput();
    inp2.dashPressed = true;
    stepSimulation(state, inp2, FIXED_DT);
    expect(dashEvents).toBe(1);
  });

  it('#22 Click-to-Focus locks enemy without moving rally, guides squad, and Recall clears both', () => {
    const state = startNightState(22);
    state.player.x = 0;
    state.player.y = 200;
    state.rallyPoint = { x: 20, y: 200 };
    const comp = createCompanionInstance('f-comp', 'emberkit', 1, 0, 200);
    comp.attackCooldown = 99;
    state.companions = [comp];

    const nearEnemy = createEnemyInstance('near', 'swarmer', 'neutral', 1, 90, 200);
    const farFocus = createEnemyInstance('focus-me', 'swarmer', 'neutral', 1, 210, 200);
    state.enemies = [nearEnemy, farFocus];

    const clickFocus = createEmptyInput();
    clickFocus.rallyWorldPos = { x: 215, y: 205 };
    stepSimulation(state, clickFocus, FIXED_DT);

    expect(state.focusTargetId).toBe('focus-me');
    expect(state.rallyPoint).toEqual({ x: 20, y: 200 });
    expect(comp.targetId).toBe('focus-me');

    // Clicking empty ground updates rally without clearing focus
    const clickGround = createEmptyInput();
    clickGround.rallyWorldPos = { x: -200, y: 200 };
    stepSimulation(state, clickGround, FIXED_DT);
    expect(state.rallyPoint).toEqual({ x: -200, y: 200 });

    // Recall clears both rally and focus
    const recall = createEmptyInput();
    recall.recallPressed = true;
    stepSimulation(state, recall, FIXED_DT);
    expect(state.rallyPoint).toBeNull();
    expect(state.focusTargetId).toBeNull();
  });

  it('#23 Enemy attacks telegraph windup; dashing out avoids damage cleanly', () => {
    const state = startNightState(23);
    state.companions[0].x = -800;
    state.companions[0].y = -800;
    state.player.x = 200;
    state.player.y = 200;
    state.player.invulnTimer = 0;

    const enemy = createEnemyInstance('windup-e', 'skirmisher', 'neutral', 1, 220, 200);
    enemy.attackCooldown = 0;
    state.enemies = [enemy];

    const startHp = state.player.hp;
    // Tick 1 starts windup (no instant damage!)
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(enemy.attackWindupTimer).toBeGreaterThan(0);
    expect(state.player.hp).toBe(startHp);

    // Dash away to dodge before windup resolves
    const dashAway = createEmptyInput();
    dashAway.moveX = -1;
    dashAway.dashPressed = true;
    stepSimulation(state, dashAway, FIXED_DT);

    for (let i = 0; i < 25; i++) {
      stepSimulation(state, createEmptyInput(), FIXED_DT);
    }
    expect(state.player.hp).toBe(startHp);
  });

  it('#24 Tank taunts nearby enemies away from trainer and takes 20% less damage', () => {
    const state = startNightState(24);
    state.player.x = 200;
    state.player.y = 200;
    const tank = createCompanionInstance('tank-1', 'cragpup', 1, 270, 200);
    tank.attackCooldown = 99;
    const nonTank = createCompanionInstance('rng-1', 'emberkit', 1, 270, 200);
    nonTank.attackCooldown = 99;
    state.companions = [tank];

    const enemy = createEnemyInstance('taunt-e', 'skirmisher', 'neutral', 1, 210, 200);
    enemy.attackCooldown = 0;
    state.enemies = [enemy];

    // Enemy is closer to player (10u) than tank (60u) — taunt pulls it toward tank (+x)
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(enemy.vx).toBeGreaterThan(0);

    // Once within tank's melee range, windup locks onto the tank
    tank.x = 240;
    enemy.x = 210;
    enemy.attackCooldown = 0;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(enemy.windupTargetKind).toBe('companion');
    expect(enemy.windupTargetId).toBe(tank.id);

    // Compare damage taken: tank vs non-tank against same neutral hit
    const tankStart = tank.hp;
    const nonTankStart = nonTank.hp;
    state.companions = [tank, nonTank];
    const p1 = {
      id: 'p1',
      owner: 'enemy' as const,
      element: 'neutral' as const,
      x: tank.x,
      y: tank.y,
      z: 18,
      vx: 0,
      vy: 0,
      vz: 0,
      gravity: 0,
      radius: 10,
      damage: 40,
      pierce: 0,
      hitIds: [],
      life: 1,
      maxLife: 1,
      splashRadius: 0,
      color: '#fff'
    };
    const p2 = { ...p1, id: 'p2', x: nonTank.x + 1, y: nonTank.y + 1 };
    // Run one-by-one so projectiles hit each companion independently
    state.companions = [tank];
    state.projectiles = [p1];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    state.companions = [nonTank];
    state.projectiles = [p2];
    stepSimulation(state, createEmptyInput(), FIXED_DT);

    const tankTaken = tankStart - tank.hp;
    const nonTankTaken = nonTankStart - nonTank.hp;
    expect(tankTaken).toBeLessThan(nonTankTaken);
  });

  it('#24 Support triage-heals injured allies; Striker executes focused/low-HP; Ranged snipes; AoE targets packs', () => {
    // Support triage heal
    const s1 = startNightState(2401);
    const sup = createCompanionInstance('sup-1', 'sproutling', 1, 0, 120);
    sup.attackCooldown = 0;
    s1.companions = [sup];
    s1.player.x = 40;
    s1.player.y = 120;
    s1.player.hp = 40; // < 75%
    s1.enemies = [createEnemyInstance('e-sup', 'brute', 'neutral', 5, 100, 120)];
    stepSimulation(s1, createEmptyInput(), FIXED_DT);
    expect(s1.player.hp).toBeGreaterThan(40);

    // Striker bonus on focused target
    const s2 = startNightState(2402);
    const stUnfocused = createCompanionInstance('st-1', 'pebblefin', 1, 0, 120);
    stUnfocused.attackCooldown = 0;
    s2.companions = [stUnfocused];
    let normalDmg = 0;
    let focusedDmg = 0;
    onGameEvent(s2, 'onHit', (_st, payload) => {
      if (payload.targetKind !== 'enemy' || payload.sourceId !== stUnfocused.id) return;
      if (s2.focusTargetId) focusedDmg += payload.finalDamage;
      else normalDmg += payload.finalDamage;
    });
    const e1 = createEnemyInstance('e1', 'brute', 'neutral', 5, 80, 120);
    s2.enemies = [e1];
    s2.player.attackCooldown = 99;
    stepSimulation(s2, createEmptyInput(), FIXED_DT);
    // Advance projectiles to hit
    for (let i = 0; i < 30; i++) stepSimulation(s2, createEmptyInput(), FIXED_DT);

    s2.focusTargetId = e1.id;
    stUnfocused.attackCooldown = 0;
    s2.player.attackCooldown = 99;
    s2.projectiles = [];
    stepSimulation(s2, createEmptyInput(), FIXED_DT);
    for (let i = 0; i < 30; i++) stepSimulation(s2, createEmptyInput(), FIXED_DT);
    expect(focusedDmg).toBeGreaterThan(normalDmg);

    // Ranged bonus at >= 140 units vs point-blank
    const measureRanged = (dist: number) => {
      const sr = startNightState(2403);
      const rng = createCompanionInstance('rng-1', 'emberkit', 1, 0, 120);
      rng.attackCooldown = 0;
      sr.companions = [rng];
      let dmg = 0;
      onGameEvent(sr, 'onHit', (_st, payload) => {
        if (payload.targetKind === 'enemy' && !payload.isDot && payload.sourceId === rng.id) {
          dmg += payload.finalDamage;
        }
      });
      sr.enemies = [createEnemyInstance('er', 'brute', 'neutral', 5, dist, 120)];
      sr.enemies[0].attackCooldown = 99;
      stepSimulation(sr, createEmptyInput(), FIXED_DT);
      for (let i = 0; i < 40; i++) stepSimulation(sr, createEmptyInput(), FIXED_DT);
      return dmg;
    };
    expect(measureRanged(190)).toBeGreaterThan(measureRanged(50));

    // AoE prefers enemy pack over slightly closer isolated enemy
    const sa = startNightState(2404);
    sa.player.x = 0;
    sa.player.y = 0;
    const aoe = createCompanionInstance('aoe-1', 'cinderwing', 1, 0, 0);
    aoe.attackCooldown = 99;
    sa.companions = [aoe];
    sa.enemies = [
      createEnemyInstance('solo', 'swarmer', 'neutral', 1, -170, 0),
      createEnemyInstance('pack-1', 'swarmer', 'neutral', 1, 220, 0),
      createEnemyInstance('pack-2', 'swarmer', 'neutral', 1, 240, 10),
      createEnemyInstance('pack-3', 'swarmer', 'neutral', 1, 230, -15),
      createEnemyInstance('pack-4', 'swarmer', 'neutral', 1, 245, -8)
    ];
    stepSimulation(sa, createEmptyInput(), FIXED_DT);
    expect(aoe.targetId?.startsWith('pack-')).toBe(true);
  });
});
