import type { SpatialHash } from '../spatialHash';
import type { EnemyInstance, GamePhase, GameState, InputState, Modifier } from '../types';

export interface SimulationStepContext {
  input: InputState;
  inputsByPlayer?: Record<string, InputState>;
  dt: number;
  mods: Modifier[];
  enemyGrid: SpatialHash<EnemyInstance>;
}

export interface SimulationSystem {
  name: string;
  phases?: readonly GamePhase[];
  run(state: GameState, ctx: SimulationStepContext): void;
}
