import { describe, expect, it } from 'bun:test';
import allCards from '../shared/cards.json';
import type { BaseCard, GameState, PlayerState } from '../shared/types';
import {
    activateCommand,
    attackUnit,
    createInitialState,
    discardFromHand,
    nextPhase,
    playCard,
    replaceCommand,
    resolveMulligan,
    resolvePendingAction,
    startMulligan,
    toggleRest,
} from './engine';

const catalog = allCards as BaseCard[];

function randInt(max: number): number {
    return Math.floor(Math.random() * max);
}

function collectAllCardInstances(state: GameState): string[] {
    const ids: string[] = [];
    for (const pid of ['P1', 'P2'] as const) {
        const p = state.players[pid];
        if (!p) continue;
        for (const c of p.mainDeck) ids.push(c.instanceId);
        for (const c of p.commandDeck) ids.push(c.instanceId);
        for (const c of p.hand) ids.push(c.instanceId);
        for (const c of p.discard) ids.push(c.instanceId);
        for (const c of p.commandDiscard) ids.push(c.instanceId);
        for (const s of p.slots) {
            if (!s) continue;
            ids.push(s.character.instanceId);
            if (s.attachedCommand) ids.push(s.attachedCommand.instanceId);
        }
    }
    return ids;
}

function cmdZoneSum(p: PlayerState | undefined): number {
    if (!p) return 0;
    const attached = p.slots.reduce((sum, s) => sum + (s?.attachedCommand ? 1 : 0), 0);
    return p.commandDeck.length + p.commandDiscard.length + attached;
}

function mainZoneSum(p: PlayerState | undefined): number {
    if (!p) return 0;
    const chars = p.slots.reduce((sum, s) => sum + (s ? 1 : 0), 0);
    return p.mainDeck.length + p.hand.length + p.discard.length + chars;
}

function dumpPlayers(state: GameState) {
    for (const pid of ['P1', 'P2'] as const) {
        const p = state.players[pid];
        if (!p) continue;
        console.error(pid, {
            main: p.mainDeck.length,
            cmd: p.commandDeck.length,
            hand: p.hand.length,
            disc: p.discard.length,
            cmdDisc: p.commandDiscard.length,
            mainSum: mainZoneSum(p),
            cmdSum: cmdZoneSum(p),
            slots: p.slots.map((s) =>
                s ? [s.character.instanceId, s.attachedCommand?.instanceId ?? null] : null
            ),
        });
    }
}

function logCardDiff(state: GameState, initialIds: Set<string>, context: string) {
    const currentIds = collectAllCardInstances(state);
    const currentSet = new Set(currentIds);

    const missing = [...initialIds].filter((id) => !currentSet.has(id));
    const extra = currentIds.filter((id) => !initialIds.has(id));

    const freq = new Map<string, number>();
    for (const id of currentIds) freq.set(id, (freq.get(id) ?? 0) + 1);
    const duplicates = [...freq.entries()].filter(([, count]) => count > 1);

    console.error(`\n=== [${context}] CARD DRIFT ===`);
    console.error(`initial=${initialIds.size}, current=${currentIds.length}, unique=${currentSet.size}`);
    console.error('missing:', missing);
    console.error('extra:', extra);
    console.error('duplicates:', duplicates);
    console.error('pendingAction:', state.pendingAction);
    console.error('stack length:', state.stack.length);
    console.error('last logs:', state.logs.slice(-8));
    dumpPlayers(state);
}

function assertInvariants(
    state: GameState,
    initialTotalCount: number,
    initialIds: Set<string>,
    context: string
) {
    const allIds = collectAllCardInstances(state);
    const uniqueIds = new Set(allIds);

    if (allIds.length !== initialTotalCount || uniqueIds.size !== allIds.length) {
        logCardDiff(state, initialIds, context);
    }

    expect(uniqueIds.size, `[${context}] พบ instanceId ซ้ำ`).toBe(allIds.length);
    expect(
        allIds.length,
        `[${context}] จำนวนการ์ดรวมเปลี่ยน (${allIds.length} != ${initialTotalCount})`
    ).toBe(initialTotalCount);

    for (const pid of ['P1', 'P2'] as const) {
        const p = state.players[pid];
        if (!p) continue;
        expect(p.score, `[${context}] แต้มของ ${pid} ติดลบ`).toBeGreaterThanOrEqual(0);
    }
}

function resolvePendingBotStep(state: GameState) {
    const pending = state.pendingAction;
    if (!pending) return;

    const targetPid = pending.playerId as 'P1' | 'P2';

    if (pending.type === 'INFO_VIEW') {
        resolvePendingAction(state, targetPid, {});
        return;
    }

    if (pending.type === 'SELECT_SLOTS') {
        const opts = pending.options ?? [];
        if (pending.optional && Math.random() < 0.35) {
            resolvePendingAction(state, targetPid, { skip: true });
            return;
        }

        const need = Math.min(opts.length, pending.selectCount ?? 1);
        const pool = [...opts];
        const picked: { ownerId: string; slotIndex: number }[] = [];
        while (picked.length < need && pool.length > 0) {
            const idx = randInt(pool.length);
            const [item] = pool.splice(idx, 1);
            if (item) {
                picked.push({ ownerId: item.ownerId, slotIndex: item.slotIndex });
            }
        }

        resolvePendingAction(state, targetPid, { slots: picked });
        return;
    }

    const opts = pending.options ?? [];
    const minSelect = pending.minSelect ?? 1;
    const maxSelect = pending.maxSelect ?? minSelect;
    const count = Math.min(opts.length, Math.max(minSelect, maxSelect));

    if (pending.optional && Math.random() < 0.35) {
        resolvePendingAction(state, targetPid, { skip: true });
        return;
    }

    if (opts.length < minSelect) {
        if (pending.optional) {
            resolvePendingAction(state, targetPid, { skip: true });
        } else {
            state.pendingAction = null;
        }
        return;
    }

    const pool = [...opts];
    const picked: string[] = [];
    while (picked.length < count && pool.length > 0) {
        const idx = randInt(pool.length);
        const [item] = pool.splice(idx, 1);
        if (item?.instanceId) picked.push(item.instanceId);
    }

    resolvePendingAction(state, targetPid, { cardInstanceIds: picked });
}

function runRandomStep(state: GameState) {
    const pid = state.activePlayerId as 'P1' | 'P2';
    const p = state.players[pid];
    if (!p) return;

    if (state.pendingAction) {
        resolvePendingBotStep(state);
        return;
    }

    if (state.phase === 'MAIN') {
        const actions: Array<() => void> = [];

        p.hand.forEach((c) => {
            if (c.card.type === 'Character') {
                const slotIdx = randInt(3);
                actions.push(() => playCard(state, pid, c.instanceId, slotIdx));
            } else if (c.card.type === 'Skill') {
                actions.push(() => playCard(state, pid, c.instanceId));
            }
        });

        p.slots.forEach((unit, idx) => {
            if (!unit) return;
            actions.push(() => toggleRest(state, pid, idx));
            if (!unit.isRest && unit.attachedCommand && !unit.usedCmdThisTurn) {
                actions.push(() => activateCommand(state, pid, idx));
            }
            if (!unit.isRest && p.hand.length > 0) {
                const pick = p.hand[randInt(p.hand.length)]!;
                actions.push(() => replaceCommand(state, pid, idx, pick.instanceId));
            }
        });

        actions.push(() => nextPhase(state));

        const chosen = actions[randInt(actions.length)]!;
        chosen();
        return;
    }

    if (state.phase === 'ATTACK') {
        const attackers = p.slots
            .map((u, idx) => ({ u, idx }))
            .filter(({ u }) => u && !u.isRest);

        if (attackers.length > 0 && Math.random() < 0.7) {
            const target = attackers[randInt(attackers.length)]!;
            attackUnit(state, pid, target.idx);
        } else {
            nextPhase(state);
        }
        return;
    }

    if (state.phase === 'END') {
        while (p.hand.length > p.maxHandSize) {
            const pick = p.hand[randInt(p.hand.length)]!;
            discardFromHand(state, pid, pick.instanceId);
        }
        nextPhase(state);
        return;
    }

    nextPhase(state);
}

describe('Random Simulation Fuzz Test', () => {
    it('จำลองการเล่นสุ่ม 500 เกม โดยไม่แครชและการ์ดไม่หาย/ซ้ำ', () => {
        const GAMES = 500;
        const MAX_STEPS_PER_GAME = 250;
        let finishedGames = 0;

        for (let g = 1; g <= GAMES; g++) {
            const state = createInitialState(catalog);
            state.firstPlayerId = g % 2 === 0 ? 'P1' : 'P2';
            state.setupPhase = 'MULLIGAN';
            startMulligan(state, 5);

            const initialIds = new Set(collectAllCardInstances(state));
            const initialCount = initialIds.size;

            for (const pid of ['P1', 'P2'] as const) {
                const hand = state.players[pid]!.hand;
                const swapIds = hand.filter(() => Math.random() < 0.4).map((c) => c.instanceId);
                resolveMulligan(state, pid, swapIds, 5);
            }

            assertInvariants(state, initialCount, initialIds, `Game ${g} after mulligan`);

            let steps = 0;
            while (!state.winnerId && steps < MAX_STEPS_PER_GAME) {
                steps++;

                const beforeP1Cmd = cmdZoneSum(state.players.P1);
                const beforeP2Cmd = cmdZoneSum(state.players.P2);
                const beforeP1Main = mainZoneSum(state.players.P1);
                const beforeP2Main = mainZoneSum(state.players.P2);

                runRandomStep(state);

                let pendingGuard = 0;
                while (state.pendingAction && pendingGuard < 10) {
                    pendingGuard++;
                    resolvePendingBotStep(state);
                }

                if (!state.pendingAction) {
                    const afterP1Cmd = cmdZoneSum(state.players.P1);
                    const afterP2Cmd = cmdZoneSum(state.players.P2);
                    const afterP1Main = mainZoneSum(state.players.P1);
                    const afterP2Main = mainZoneSum(state.players.P2);

                    if (
                        afterP1Cmd < beforeP1Cmd ||
                        afterP2Cmd < beforeP2Cmd ||
                        afterP1Main < beforeP1Main ||
                        afterP2Main < beforeP2Main
                    ) {
                        console.error('\n[ZONE DROP DETECTED]', {
                            game: g,
                            step: steps,
                            phase: state.phase,
                            active: state.activePlayerId,
                            p1Cmd: `${beforeP1Cmd} -> ${afterP1Cmd}`,
                            p2Cmd: `${beforeP2Cmd} -> ${afterP2Cmd}`,
                            p1Main: `${beforeP1Main} -> ${afterP1Main}`,
                            p2Main: `${beforeP2Main} -> ${afterP2Main}`,
                            lastLog: state.logs.at(-1),
                        });
                    }

                    assertInvariants(
                        state,
                        initialCount,
                        initialIds,
                        `Game ${g} step ${steps} (${state.phase})`
                    );
                }
            }

            if (state.winnerId) finishedGames++;
        }

        expect(finishedGames).toBeGreaterThan(0);
        console.log(`Simulation done: ${finishedGames}/${GAMES} games finished cleanly`);
    });
});