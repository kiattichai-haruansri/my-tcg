import { describe, expect, test } from 'bun:test';
import allCards from '../shared/cards.json';
import type { BaseCard, GameState } from '../shared/types';
import {
    createInitialState,
    drawCard,
    nextPhase,
    playCard,
    resolveMulligan,
    startMulligan,
} from './engine';

function makeState(): GameState {
    return createInitialState(allCards as BaseCard[]);
}

describe('engine core lifecycle', () => {
    test('initializes P1/P2 states and starting hands', () => {
        const state = makeState();

        expect(state.players.P1).toBeDefined();
        expect(state.players.P2).toBeDefined();
        expect(state.players.P1!.hand.length).toBeGreaterThan(0);
        expect(state.players.P2!.hand.length).toBeGreaterThan(0);
        expect(state.winnerId).toBeUndefined();
    });

    test('mulligan replaces selected cards and preserves hand size', () => {
        const state = makeState();
        startMulligan(state, 5);

        const p1 = state.players.P1!;
        const initialHandSize = p1.hand.length;
        const toReplace = p1.hand.slice(0, 2).map((c) => c.instanceId);

        resolveMulligan(state, 'P1', toReplace, 5);

        expect(state.mulliganDone?.P1).toBe(true);
        expect(p1.hand.length).toBe(initialHandSize);
        for (const id of toReplace) {
            expect(p1.hand.some((c) => c.instanceId === id)).toBe(false);
        }
    });

    test('drawCard recycles discard pile when main deck is empty', () => {
        const state = makeState();
        const p1 = state.players.P1!;

        p1.discard.push(...p1.mainDeck);
        p1.mainDeck = [];
        const beforeHand = p1.hand.length;

        drawCard(state, 'P1', 1);

        expect(p1.hand.length).toBe(beforeHand + 1);
    });

    test('nextPhase advances turns without leaving dangling pendingAction', () => {
        const state = makeState();
        state.setupPhase = 'DONE';
        state.activePlayerId = 'P1';
        state.phase = 'MAIN';

        const startTurn = state.turnNumber;
        for (let i = 0; i < 6; i++) {
            nextPhase(state);
        }

        expect(state.turnNumber).toBeGreaterThan(startTurn);
        expect(state.pendingAction).toBeNull();
    });

    test('playing a character into an occupied or out-of-range slot fails cleanly', () => {
        const state = makeState();
        state.setupPhase = 'DONE';
        state.activePlayerId = 'P1';
        state.phase = 'MAIN';

        const p1 = state.players.P1!;
        const charCard = p1.hand.find((c) => c.card.type === 'Character');
        if (!charCard) return;

        playCard(state, 'P1', charCard.instanceId, 0);
        const secondChar = p1.hand.find((c) => c.card.type === 'Character');
        if (!secondChar) return;

        expect(() => playCard(state, 'P1', secondChar.instanceId, 0)).toThrow();
    });
});