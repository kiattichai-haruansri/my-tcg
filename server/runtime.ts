import type { GameState, PendingAnswer } from '../shared/types';
import { EffectQueue } from './effectQueue';

const create = () => ({
  queue: new EffectQueue(),
  resolvers: new Map<string, (a: PendingAnswer) => void>(),
  costJobs: new Map<string, { playerId: string; instanceId: string; slotIndex?: number; cost: number }>(),
});
const runtimes = new WeakMap<GameState, ReturnType<typeof create>>();

export function runtime(state: GameState) {
  let r = runtimes.get(state);
  if (!r) runtimes.set(state, (r = create()));
  return r;
}