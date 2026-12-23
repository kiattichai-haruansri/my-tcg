import type { CardInstance, GameState } from '../../shared/types';

export type EffectContext = {
    state: GameState;
    playerId: string;
    slotIndex?: number;
    card?: CardInstance;
    popTopCommand?: () => CardInstance | null;
    endTurn?: () => void;
    resolveTrigger?: (slotIndex: number, cmd: CardInstance) => boolean;
};

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;