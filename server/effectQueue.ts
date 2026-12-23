// server/effectQueue.ts
import type { GameState } from '../shared/types';

export type EffectSourceKind =
    | 'REPLACEMENT'
    | 'GUARD'
    | 'TRIGGER'
    | 'ON_LEAVE'
    | 'CASCADE'
    | 'ON_PLAY'
    | 'ACTIVATE'
    | 'END_TURN'
    | 'CLEANUP';

export interface QueuedEffect {
    id: string;
    sourceKind: EffectSourceKind;
    tier: number;
    controllerId: string;
    originOwnerId: string;
    slotIndex: number;
    sequence: number;
    interruptsTurn?: boolean;
    run: () => void;
}

const KIND_TIER: Record<EffectSourceKind, number> = {
    REPLACEMENT: 10,
    GUARD: 20,
    TRIGGER: 30,
    ON_LEAVE: 40,
    CASCADE: 50,
    ON_PLAY: 60,
    ACTIVATE: 60,
    END_TURN: 70,
    CLEANUP: 80,
};

export class EffectQueue {
    private seq = 0;
    private items: QueuedEffect[] = [];
    private flushing = false;
    private endTurnRequested = false;
    private endTurnCallback: (() => void) | null = null;

    clear() {
        this.items = [];
        this.flushing = false;
        this.endTurnRequested = false;
        this.endTurnCallback = null;
    }

    /** จองสิทธิ์จบเทิร์นไว้ก่อน แล้วค่อยให้ drain() เรียกเมื่อคิวและ prompt หมด */
    requestEndTurn(onEndTurn?: () => void) {
        this.endTurnRequested = true;
        if (onEndTurn) this.endTurnCallback = onEndTurn;
    }

    enqueue(
        state: GameState,
        input: Omit<QueuedEffect, 'id' | 'tier' | 'sequence'> & { tierOffset?: number },
        onEndTurn?: () => void
    ) {
        const tier = KIND_TIER[input.sourceKind] + (input.tierOffset ?? 0);
        this.items.push({
            ...input,
            id: `eff_${++this.seq}`,
            tier,
            sequence: this.seq,
        });
        if (input.interruptsTurn) {
            this.requestEndTurn(onEndTurn);
        } else if (onEndTurn) {
            this.endTurnCallback = onEndTurn;
        }
        this.drain(state, onEndTurn);
    }

    drain(state: GameState, onEndTurn?: () => void) {
        if (onEndTurn) this.endTurnCallback = onEndTurn;
        if (this.flushing || state.pendingAction) return;
        this.flushing = true;

        try {
            while (this.items.length > 0 && !state.pendingAction) {
                const active = state.activePlayerId;
                this.items.sort((a, b) => {
                    if (a.tier !== b.tier) return a.tier - b.tier;
                    const aTurn = a.controllerId === active ? 0 : 1;
                    const bTurn = b.controllerId === active ? 0 : 1;
                    if (aTurn !== bTurn) return aTurn - bTurn;
                    if (a.slotIndex !== b.slotIndex) return a.slotIndex - b.slotIndex;
                    return a.sequence - b.sequence;
                });

                const next = this.items.shift()!;
                next.run();
            }

            // เคลียร์คิวและ prompt หมดแล้ว ค่อยสั่งจบเทิร์นครั้งเดียว
            if (this.items.length === 0 && !state.pendingAction && this.endTurnRequested) {
                const finish = this.endTurnCallback;
                this.endTurnRequested = false;
                this.endTurnCallback = null;
                finish?.();
            }
        } finally {
            this.flushing = false;
        }
    }
}

export const effectQueue = new EffectQueue();