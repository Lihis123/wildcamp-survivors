import { describe, expect, it } from 'vitest';
import { applyDraftCard, createCompanionInstance, generateMorningDraft } from '../cards';
import { COMPANION_SPECIES, MAX_PARTY_SIZE, getSpeciesById } from '../companions';
import { mulberry32 } from '../rng';
import { createNewGame } from '../simulation';

describe('morning card draft and evolution', () => {
  it('always offers 3 distinct species starter cards on Day 1', () => {
    const state = createNewGame(101);
    const cards = generateMorningDraft(state, mulberry32(101));
    expect(cards).toHaveLength(3);
    const ids = new Set(cards.map((c) => c.speciesId));
    expect(ids.size).toBe(3);
    expect(cards.every((c) => !c.isUpgrade)).toBe(true);
  });

  it('upgrades owned companions and evolves at Lv.3 (Stage 2) and Lv.5 (Stage 3)', () => {
    const state = createNewGame(202);
    const species = getSpeciesById('emberkit');
    const comp = createCompanionInstance('comp-1', 'emberkit', 1, 0, 80);
    state.companions.push(comp);

    for (let targetLv = 2; targetLv <= 5; targetLv++) {
      state.phase = 'MORNING_DRAFT';
      state.draftCards = [
        {
          id: `upgrade-${targetLv}`,
          speciesId: 'emberkit',
          isUpgrade: true,
          currentLevel: targetLv - 1,
          nextLevel: targetLv,
          willEvolve: targetLv === 3 || targetLv === 5,
          currentFormName: comp.formName,
          nextFormName: targetLv >= 5 ? species.forms[2] : targetLv >= 3 ? species.forms[1] : species.forms[0],
          nextStage: targetLv >= 5 ? 3 : targetLv >= 3 ? 2 : 1,
          element: species.element,
          role: species.role,
          summary: 'upgrade',
          burstName: species.burstName
        }
      ];
      expect(applyDraftCard(state, `upgrade-${targetLv}`)).toBe(true);
      expect(comp.level).toBe(targetLv);
      if (targetLv === 3) {
        expect(comp.stage).toBe(2);
        expect(comp.formName).toBe('Flarelynx');
      }
      if (targetLv === 5) {
        expect(comp.stage).toBe(3);
        expect(comp.formName).toBe('Solarion');
      }
    }
    expect(state.stats.evolutionsTriggered).toBe(2);
  });

  it('strictly offers upgrade cards when party is at MAX_PARTY_SIZE', () => {
    const state = createNewGame(303);
    for (let i = 0; i < MAX_PARTY_SIZE; i++) {
      state.companions.push(
        createCompanionInstance(`comp-${i}`, COMPANION_SPECIES[i].id, 1, 0, 0)
      );
    }
    const cards = generateMorningDraft(state, mulberry32(303));
    expect(cards).toHaveLength(3);
    expect(cards.every((c) => c.isUpgrade)).toBe(true);
    const ownedIds = new Set(state.companions.map((c) => c.speciesId));
    for (const c of cards) {
      expect(ownedIds.has(c.speciesId)).toBe(true);
    }
  });
});
