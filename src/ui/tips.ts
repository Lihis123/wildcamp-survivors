import { hasAnyAffordableCampAction } from '../engine/camp';
import type { UserSettings } from '../engine/settings';
import type { GameState } from '../engine/types';

export interface OnboardingTip {
  id: string;
  text: string;
  when: (state: GameState) => boolean;
}

export const ONBOARDING_TIPS: readonly OnboardingTip[] = [
  {
    id: 'day1_explore',
    text: 'Daytime: Explore for Timber, berries, and Shrines — or press G (or click a pet) to send pets foraging across the map. Press N to start Night early for +15% Burst.',
    when: (s) => s.phase === 'DAY' && s.day === 1
  },
  {
    id: 'camp_upgrade',
    text: 'Tip: You can afford a Camp Upgrade or Repair! Press C (or tap Camp) to fortify walls, build watchtowers, or boost your squad.',
    when: (s) => s.phase === 'DAY' && hasAnyAffordableCampAction(s.camp, s.resources)
  },
  {
    id: 'first_night',
    text: 'Night: Shift to Dash-dodge attacks. Click an enemy to Focus fire, or click the ground to drop a Rally Beacon (R recalls).',
    when: (s) => s.phase === 'NIGHT' && s.day === 1
  },
  {
    id: 'burst_ready',
    text: 'Synergy Burst READY! Press Space/E (or tap BURST) to unleash every active companion’s ultimate attack.',
    when: (s) =>
      s.phase === 'NIGHT' &&
      s.burstCharge >= s.burstMax &&
      s.companions.some((c) => !c.fainted)
  },
  {
    id: 'first_boss',
    text: 'Boss Wave! Watch for glowing AoE telegraph rings and dash out before impact. Click the boss to Focus your squad on it.',
    when: (s) => s.phase === 'NIGHT' && s.enemies.some((e) => e.isBoss && e.hp > 0)
  }
];

export function selectNextTip(state: GameState, settings: UserSettings): OnboardingTip | null {
  if (!settings.showTips) return null;
  for (let i = 0; i < ONBOARDING_TIPS.length; i++) {
    const tip = ONBOARDING_TIPS[i];
    if (settings.dismissedTips.includes(tip.id)) continue;
    if (tip.when(state)) return tip;
  }
  return null;
}
