import { companionSystem } from './companionSystem';
import { daySystem } from './daySystem';
import { enemySystem } from './enemySystem';
import { nightWaveSystem } from './nightWaveSystem';
import { phaseSystem } from './phaseSystem';
import { pickupSystem } from './pickupSystem';
import { playerSystem } from './playerSystem';
import { projectileSystem } from './projectileSystem';
import { timersSystem } from './timersSystem';
import type { SimulationSystem } from './types';
import { watchtowerSystem } from './watchtowerSystem';
import { zoneSystem } from './zoneSystem';

export const DEFAULT_SIMULATION_SYSTEMS: readonly SimulationSystem[] = [
  timersSystem,
  playerSystem,
  daySystem,
  nightWaveSystem,
  watchtowerSystem,
  companionSystem,
  pickupSystem,
  enemySystem,
  projectileSystem,
  zoneSystem,
  phaseSystem
];

export type { SimulationStepContext, SimulationSystem } from './types';
