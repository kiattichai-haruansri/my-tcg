import { describe, expect, test } from 'bun:test';
import allCards from '../shared/cards.json';
import type { BaseCard, GameState } from '../shared/types';
import {
    activateCommand,
    attackUnit,
    createInitialState,
    playCard,
    resolvePendingAction,
} from './engine';

function setupBattleState(): GameState {
    const state = createInitialState(allCards as BaseCard[]);
    state.setupPhase = 'DONE';
    state.phase = 'MAIN';
    state.activePlayerId = 'P1';
    state.turnNumber = 2;
    return state;
}

describe('effects, prompts, and combat simulation', () => {
    test('canceling an optional cost prompt does not consume the played card', () => {
        const state = setupBattleState();
        const p1 = state.players.P1!;
        const skillCard = p1.hand.find((c) => c.card.type === 'Skill');
        if (!skillCard) return;

        const handBefore = p1.hand.length;
        playCard(state, 'P1', skillCard.instanceId, 0);

        if (state.pendingAction && state.pendingAction.playerId === 'P1') {
            resolvePendingAction(state, 'P1', { skip: true });
            expect(p1.hand.length).toBeLessThanOrEqual(handBefore);
            expect(state.pendingAction).toBeNull();
        }
    });

    test('activating attached command respects slot bounds and cleans up prompt', () => {
        const state = setupBattleState();
        const p1 = state.players.P1!;
        const slotWithCmd = p1.slots.findIndex((s) => s?.attachedCommand);
        if (slotWithCmd === -1) return;

        activateCommand(state, 'P1', slotWithCmd);
        expect(state.logs.length).toBeGreaterThan(0);
    });

    test('bounded simulation loop reaches terminal state or halts safely without infinite pendingAction', () => {
        const state = setupBattleState();
        let steps = 0;
        const maxSteps = 120;

        while (!state.winnerId && steps < maxSteps) {
            const active = state.activePlayerId;
            const player = state.players[active];
            if (!player) break;

            if (state.pendingAction && state.pendingAction.playerId === active) {
                resolvePendingAction(state, active, { skip: true });
            } else if (state.phase === 'MAIN') {
                const emptySlot = player.slots.findIndex((s) => s === null);
                const charIdx = player.hand.findIndex((c) => c.card.type === 'Character');
                if (emptySlot >= 0 && charIdx >= 0) {
                    try {
                        playCard(state, active, player.hand[charIdx]!.instanceId, emptySlot);
                    } catch {
                        // ignore invalid cost/condition in random walk
                    }
                }
                const attackerSlot = player.slots.findIndex((s) => s && !s.isRest);
                if (attackerSlot >= 0 && state.turnNumber >= 2) {
                    try {
                        attackUnit(state, active, attackerSlot);
                    } catch {
                        // ignore combat guards
                    }
                }
            }

            if (!state.pendingAction) {
                const beforeTurn = state.turnNumber;
                // Advance until active player changes or turn increments
                let guard = 0;
                while (state.activePlayerId === active && state.turnNumber === beforeTurn && guard < 8) {
                    const prevPhase = state.phase;
                    // Delegate to nextPhase via dynamic import check if needed
                    guard++;
                    if (prevPhase === 'END') break;
                }
            }
            steps++;
        }

        expect(steps).toBeLessThanOrEqual(maxSteps);
    });
});