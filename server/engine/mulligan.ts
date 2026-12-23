import type { CardInstance, GameState } from '../../shared/types';
import { drawCard, shuffle } from './deck';

export function startMulligan(state: GameState, _handSize = 4) {
    state.mulliganDone = { P1: false, P2: false };
    state.phase = 'MULLIGAN' as GameState['phase'];
    state.logs.push('เริ่มเฟสเปลี่ยนมือเริ่มต้น (Mulligan)');
}

export function resolveMulligan(
    state: GameState,
    playerId: 'P1' | 'P2',
    discardInstanceIds: string[],
    handSize = 4
) {
    const player = state.players[playerId];
    if (!player) return;

    const uniqueIds = new Set(discardInstanceIds);
    const kept: CardInstance[] = [];
    const returned: CardInstance[] = [];

    for (const card of player.hand) {
        if (uniqueIds.has(card.instanceId)) returned.push(card);
        else kept.push(card);
    }

    if (returned.length > 0) {
        player.mainDeck.push(...returned);
        player.mainDeck = shuffle(player.mainDeck);
    }

    player.hand = kept;
    const needDraw = Math.max(0, handSize - kept.length);
    if (needDraw > 0) {
        drawCard(state, playerId, needDraw);
    }

    state.mulliganDone = { ...(state.mulliganDone ?? {}), [playerId]: true };
    state.logs.push(`${playerId} เปลี่ยนมือ ${returned.length} ใบ`);

    if (state.mulliganDone.P1 && state.mulliganDone.P2 && state.firstPlayerId) {
        state.setupPhase = 'DONE';
        state.phase = 'MAIN';
        state.activePlayerId = state.firstPlayerId;
        state.players[state.firstPlayerId]!.turnCount = Math.max(
            1,
            state.players[state.firstPlayerId]!.turnCount
        );
        state.logs.push(`จบเฟส Mulligan — เข้าสู่ Turn 1 (${state.firstPlayerId} MAIN)`);
    }
}