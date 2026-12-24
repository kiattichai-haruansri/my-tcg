import type { CardInstance, GameState, PlayerState, UnitOnField } from '../../shared/types';
import {
    cleanupExpiredColorShifts,
    enqueueEndTurnUnitEffects,
    onCommandPlay,
    onCommandTrigger,
} from '../effects';
import { runtime } from '../runtime';
import { drawCard, getOpponentId, popTopCommand } from './deck';

export function checkWinner(state: GameState, player: PlayerState): boolean {
    if (player.score >= player.targetScore) {
        state.winnerId = player.id;
        state.logs.push(`🏆 ${player.id} ชนะเกมแล้ว! (คะแนน ${player.score}/${player.targetScore})`);
        return true;
    }
    return false;
}

export function createEffectContextCallbacks(state: GameState, player: PlayerState) {
    return {
        popTopCommand: () => popTopCommand(state, player),
        endTurn: () => {
            if (!checkWinner(state, player)) switchTurn(state, player.id);
        },
        resolveTrigger: (targetSlot: number, revealedCmd: CardInstance) => {
            const targetUnit = player.slots[targetSlot];
            if (!targetUnit) return false;
            return resolveTriggeredCommand(state, player, targetUnit, targetSlot, revealedCmd);
        },
    };
}

export function resolveTriggeredCommand(
    state: GameState,
    player: PlayerState,
    unit: UnitOnField,
    slotIndex: number,
    cmd: CardInstance
): boolean {
    const trigPoints = cmd.card.points ?? 5;
    player.score += trigPoints;
    player.commandDiscard.push(cmd);
    unit.attachedCommand = null;

    const callbacks = createEffectContextCallbacks(state, player);
    const handledCustom = onCommandTrigger[cmd.card.id]?.({
        state,
        playerId: player.id,
        slotIndex,
        card: cmd,
        ...callbacks,
    });

    if (handledCustom) return true;

    state.logs.push(
        `[${player.id}] ⚡ TRIGGER! "${cmd.card.name}" ได้ +${trigPoints} แต้มทันที (รวม ${player.score}/${player.targetScore}) → หลุดลง Command Drop และตัดจบเทิร์น!`
    );
    if (!checkWinner(state, player)) switchTurn(state, player.id);
    return true;
}

export function switchTurn(state: GameState, currentPlayerId: string) {
    cleanupExpiredColorShifts(state);

    const nextPlayerId = getOpponentId(currentPlayerId);
    const nextPlayer = state.players[nextPlayerId]!;
    state.activePlayerId = nextPlayerId;
    state.turnNumber += 1;
    nextPlayer.turnCount += 1;
    state.phase = 'START';

    for (let slotIndex = 0; slotIndex < nextPlayer.slots.length; slotIndex++) {
        const unit = nextPlayer.slots[slotIndex];
        if (!unit) continue;
        unit.isRest = false;
        unit.usedCmdThisTurn = false;
        unit.overwrittenThisTurn = false;

        if (!unit.attachedCommand) {
            const nextCmd = popTopCommand(state, nextPlayer);
            if (nextCmd) {
                unit.attachedCommand = nextCmd;
                state.logs.push(
                    `[${nextPlayer.id}] เริ่มเทิร์น: ติด Command "${nextCmd.card.name}" ให้ ${unit.character.card.name}`
                );
                if (nextCmd.card.isTrigger) {
                    resolveTriggeredCommand(state, nextPlayer, unit, slotIndex, nextCmd);
                    return;
                }
                onCommandPlay[nextCmd.card.id]?.({
                    state,
                    playerId: nextPlayer.id,
                    slotIndex,
                    card: nextCmd,
                });
            }
        }
    }

    drawCard(state, nextPlayerId, 1);
    state.logs.push(
        `=== Turn ${state.turnNumber} (${nextPlayerId} เทิร์นที่ ${nextPlayer.turnCount}) — ลงได้สูงสุด ${Math.min(3, nextPlayer.turnCount)} ตัว + Stand ทั้งหมด + จั่ว 1 ใบ ===`
    );
    state.phase = 'MAIN';
}

export function nextPhase(state: GameState) {
    const playerId = state.activePlayerId;
    const player = state.players[playerId]!;
    if (state.winnerId || state.pendingAction) return;

    if (state.phase === 'START') {
        state.phase = 'MAIN';
        state.logs.push(`[Turn ${state.turnNumber}] เข้าสู่ MAIN Phase (${playerId})`);
        return;
    }
    if (state.phase === 'MAIN') {
        state.phase = 'ATTACK';
        state.logs.push(`[Turn ${state.turnNumber}] เข้าสู่ ATTACK Phase (${playerId})`);
        return;
    }
    if (state.phase === 'ATTACK') {
        state.phase = 'END';
        state.logs.push(`[Turn ${state.turnNumber}] เข้าสู่ END Phase (${playerId})`);
        return;
    }

    if (player.hand.length > player.maxHandSize) {
        const excess = player.hand.length - player.maxHandSize;
        state.logs.push(`[${playerId}] ยังจบเทิร์นไม่ได้! ต้องทิ้งอีก ${excess} ใบ`);
        return;
    }

    let gained = 0;
    for (const unit of player.slots) {
        if (!unit) continue;
        if (!unit.isRest && unit.attachedCommand) {
            gained += unit.attachedCommand.card.points ?? 1;
        }
    }

    enqueueEndTurnUnitEffects(state, playerId);
    runtime(state).queue.drain(state);
    if (state.pendingAction) return;

    const penalty = player.endTurnScorePenalty ?? 0;
    if (penalty > 0) {
        gained = Math.max(0, gained - penalty);
        player.endTurnScorePenalty = 0;
        state.logs.push(`[${playerId}] ผลจาก SKL_04: แต้มจบเทิร์นถูกหัก -${penalty}`);
    }

    player.score += gained;
    state.logs.push(
        `[${playerId}] นับแต้มจบเทิร์น +${gained} แต้ม (รวม ${player.score}/${player.targetScore})`
    );

    if (checkWinner(state, player)) return;
    switchTurn(state, playerId);
}