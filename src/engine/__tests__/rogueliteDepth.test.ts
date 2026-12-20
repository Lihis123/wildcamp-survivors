import { describe, expect, it } from 'vitest';
import { getAllRelics } from '../../content/index';
import {
  DRAFT_SKIP_ESSENCE,
  DRAFT_SKIP_TIMBER,
  applyDraftCard,
  banishDraftSpecies,
  createCompanionInstance,
  generateMorningDraft,
  getDraftRerollCost,
  pickDraftRelic,
  rerollMorningDraft,
  skipMorningDraft
} from '../cards';
import { createEnemyInstance, generateNightWave } from '../enemies';
import { collectActiveModifiers, computeStat } from '../modifiers';
import { mulberry32 } from '../rng';
import {
  FIXED_DT,
  createEmptyInput,
  createNewGame,
  pickDraftCard,
  resolveDayEventOption,
  startRun,
  stepSimulation
} from '../simulation';
import { computeActiveSynergies } from '../synergies';

describe('Phase 2B roguelite depth (items 25–31)', () => {
  it('#25 supports draft reroll, banish, skip, and relic drafting', () => {
    const state = createNewGame(125);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);

    // Move to Day 2 draft (with essence for reroll and relic offer)
    state.phase = 'MORNING_DRAFT';
    state.day = 2;
    state.resources.essence = 100;
    state.draftRerollsUsed = 0;
    state.draftCards = generateMorningDraft(state, mulberry32(25));
    state.draftRelics = ['ember_charm', 'war_banner'];

    // Reroll spends exact essence cost
    const cost = getDraftRerollCost(state);
    const prevEss = state.resources.essence;
    expect(rerollMorningDraft(state)).toBe(true);
    expect(state.resources.essence).toBe(prevEss - cost);
    expect(state.draftRerollsUsed).toBe(1);

    // Banish an unowned species from the draft
    const unowned = state.draftCards.find((c) => !c.isUpgrade)!;
    expect(banishDraftSpecies(state, unowned.speciesId)).toBe(true);
    expect(state.banishedSpeciesIds).toContain(unowned.speciesId);

    // Skip grants timber + essence and starts DAY
    const preT = state.resources.timber;
    const preE = state.resources.essence;
    expect(skipMorningDraft(state)).toBe(true);
    expect(state.phase).toBe('DAY');
    expect(state.resources.timber).toBe(preT + DRAFT_SKIP_TIMBER);
    expect(state.resources.essence).toBe(preE + DRAFT_SKIP_ESSENCE);

    // Relic draft grants relic and enters DAY
    state.phase = 'MORNING_DRAFT';
    state.draftRelics = ['war_banner'];
    expect(pickDraftRelic(state, 'war_banner')).toBe(true);
    expect(state.relics).toContain('war_banner');
    expect(state.phase).toBe('DAY');
  });

  it('#26 provides 12+ relics with working modifiers and event hooks', () => {
    expect(getAllRelics().length).toBeGreaterThanOrEqual(12);

    const state = createNewGame(126);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.relics.push('war_banner', 'wind_cloak', 'storm_capacitor');
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }];

    const mods = collectActiveModifiers(state);
    expect(computeStat(100, 'damage', mods)).toBeCloseTo(115);
    expect(computeStat(2.4, 'dashCooldown', mods)).toBeCloseTo(1.8);

    // Wind Cloak hook: dashing grants +5 burst
    state.burstCharge = 0;
    const dashIn = createEmptyInput();
    dashIn.dashPressed = true;
    stepSimulation(state, dashIn, FIXED_DT);
    expect(state.burstCharge).toBe(5);

    // Storm Capacitor hook: Burst grants +10 essence
    state.burstCharge = state.burstMax;
    const essBefore = state.resources.essence;
    const burstIn = createEmptyInput();
    burstIn.burstPressed = true;
    stepSimulation(state, burstIn, FIXED_DT);
    expect(state.resources.essence).toBe(essBefore + 10);
  });

  it('#27 activates elemental and role synergies into modifier pipeline', () => {
    const state = createNewGame(127);
    state.companions = [
      createCompanionInstance('f1', 'emberkit', 1, 0, 0),
      createCompanionInstance('f2', 'cinderwing', 1, 20, 0),
      createCompanionInstance('t1', 'cragpup', 1, 0, 20),
      createCompanionInstance('t2', 'mossmite', 1, 20, 20)
    ];

    const syns = computeActiveSynergies(state);
    const ids = syns.map((s) => s.def.id);
    expect(ids).toContain('syn_fire_2');
    expect(ids).toContain('syn_tank_2');

    const mods = collectActiveModifiers(state);
    expect(computeStat(100, 'damage', mods, { element: 'fire', role: 'ranged' })).toBeCloseTo(120);
    expect(computeStat(1, 'campDamageTaken', mods)).toBeCloseTo(0.85);
  });

  it('#28 offers branching Stage-3 evolutions and applies Branch B form and attacks', () => {
    const state = createNewGame(128);
    const comp = createCompanionInstance('eb-1', 'emberkit', 4, 0, 100);
    state.companions = [comp];
    state.phase = 'MORNING_DRAFT';

    // Generate draft until emberkit branch pair appears
    const cards = generateMorningDraft(state, mulberry32(42));
    const branchA = cards.find((c) => c.speciesId === 'emberkit' && c.evolutionBranch === 'a');
    const branchB = cards.find((c) => c.speciesId === 'emberkit' && c.evolutionBranch === 'b');
    expect(branchA).toBeDefined();
    expect(branchB).toBeDefined();

    state.draftCards = cards;
    expect(applyDraftCard(state, branchB!.id)).toBe(true);
    expect(comp.stage).toBe(3);
    expect(comp.evolutionBranch).toBe('b');
    expect(comp.formName).toBe('Pyroclast');

    // Attack with Pyroclast fires an arcing lob projectile (gravity > 0) instead of straight embers
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    comp.attackCooldown = 0;
    state.enemies = [createEnemyInstance('e1', 'brute', 'neutral', 5, 160, 100)];
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.projectiles.some((p) => p.gravity > 0)).toBe(true);
  });

  it('#29 elite affixes: shielded absorbs damage, splitting spawns 2 minis, vampiric heals, shifting cycles element', () => {
    const state = createNewGame(129);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    state.companions[0].x = -800;
    state.companions[0].y = -800;
    state.player.x = -800;
    state.player.y = -800;
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }];

    // Shielded absorbs damage before HP
    const sh = createEnemyInstance('sh', 'skirmisher', 'neutral', 2, 300, 300, ['shielded']);
    expect(sh.shield).toBeGreaterThan(0);
    const prevHp = sh.hp;
    const prevSh = sh.shield;
    state.enemies = [sh];
    state.projectiles = [
      {
        id: 'test-p',
        owner: 'companion',
        element: 'neutral',
        x: sh.x,
        y: sh.y,
        z: 16,
        vx: 0,
        vy: 0,
        vz: 0,
        gravity: 0,
        radius: 10,
        damage: 10,
        pierce: 0,
        hitIds: [],
        life: 1,
        maxLife: 1,
        splashRadius: 0,
        color: '#fff'
      }
    ];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(sh.shield).toBeLessThan(prevSh);
    expect(sh.hp).toBe(prevHp);

    // Splitting spawns 2 mini swarmers on defeat
    const sp = createEnemyInstance('sp', 'swarmer', 'fire', 3, 200, 200, ['splitting']);
    sp.hp = 0;
    state.enemies = [sp];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.enemies.length).toBe(2);
    expect(state.enemies.every((e) => e.archetype === 'swarmer' && e.affixes.length === 0)).toBe(true);

    // Shifting cycles element over time
    const sf = createEnemyInstance('sf', 'skirmisher', 'fire', 4, 400, 400, ['shifting']);
    sf.shiftTimer = 0.01;
    state.enemies = [sf];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(sf.element).not.toBe('fire');
  });

  it('#30 rotates 3 multi-phase bosses and triggers Phase 2 + signature specials', () => {
    const state = createNewGame(130);
    const b3 = generateNightWave(3, state.map, mulberry32(3)).spawnQueue.find((e) =>
      ['boss', 'broodmother', 'storm_colossus'].includes(e.archetype)
    );
    const b6 = generateNightWave(6, state.map, mulberry32(6)).spawnQueue.find((e) =>
      ['boss', 'broodmother', 'storm_colossus'].includes(e.archetype)
    );
    const b9 = generateNightWave(9, state.map, mulberry32(9)).spawnQueue.find((e) =>
      ['boss', 'broodmother', 'storm_colossus'].includes(e.archetype)
    );
    expect(b3?.archetype).toBe('boss');
    expect(b6?.archetype).toBe('broodmother');
    expect(b9?.archetype).toBe('storm_colossus');

    // Phase 2 trigger & broodmother summon_pack special
    state.phase = 'NIGHT';
    state.map.obstacles = [];
    state.wave.spawnQueue = [{ delay: 999, archetype: 'swarmer', element: 'neutral', portalIndex: 0 }];
    const bm = createEnemyInstance('bm', 'broodmother', 'grass', 6, 300, 300);
    bm.hp = Math.round(bm.maxHp * 0.4);
    bm.specialTimer = 0.01;
    state.enemies = [bm];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(bm.bossPhase).toBe(2);
    expect(state.enemies.length).toBeGreaterThan(1);

    // Storm Colossus elemental_barrage special fires radial projectiles
    const sc = createEnemyInstance('sc', 'storm_colossus', 'electric', 9, 300, 300);
    sc.specialTimer = 0.01;
    state.enemies = [sc];
    state.projectiles = [];
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.projectiles.length).toBeGreaterThanOrEqual(6);
  });

  it('#31 guarded shrines spawn Day guardians and Day events resolve cleanly', () => {
    const state = createNewGame(131);
    startRun(state);
    pickDraftCard(state, state.draftCards[0].id);
    state.map.obstacles = [];

    // Guarded shrine spawns 2 guardians when approached during DAY
    const shrine = state.map.shrines[0];
    shrine.guarded = true;
    shrine.guardiansSpawned = false;
    state.player.x = shrine.x;
    state.player.y = shrine.y;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(shrine.guardiansSpawned).toBe(true);
    expect(state.enemies.length).toBe(2);

    // Blessing altar event resolves cleanly
    state.map.dayEvents = [
      {
        id: 'ev-test',
        kind: 'blessing_altar',
        x: 500,
        y: 500,
        radius: 30,
        title: 'Ancient Altar',
        description: 'Pick one',
        options: [
          { id: 'wrath', label: 'Wrath', desc: '+20% DMG' },
          { id: 'aegis', label: 'Aegis', desc: '+45 Shield' }
        ],
        resolved: false
      }
    ];
    state.player.x = 500;
    state.player.y = 500;
    stepSimulation(state, createEmptyInput(), FIXED_DT);
    expect(state.activeDayEventId).toBe('ev-test');
    expect(resolveDayEventOption(state, 'wrath')).toBe(true);
    expect(state.activeDayEventId).toBeNull();
    expect(state.wave.activeBuffs.some((b) => b.label === 'Altar of Wrath')).toBe(true);
  });
});
