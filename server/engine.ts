import type {
    BaseCard,
    GameState,
    PendingAnswer,
    UnitOnField,
} from '../shared/types';
import {
    onCharacterOverwrite,
    onCharacterPlay,
    onCommandActivate,
    onCommandPlay,
    onSkillPlay,
    onUnitRest,
    resolvePendingAction as resolveEffectPendingAction,
    resolveAttackWithReactions,
} from './effects';
import { runtime } from './runtime';
import { resolveCostJob } from './engine/costPrompt';
import {
    createPlayer,
    detachUnitCommand,
    discardUnitToZones,
    drawCard,
    nextId,
    popTopCommand,
    removeHandCardById,
} from './engine/deck';
import {
    createEffectContextCallbacks,
    nextPhase,
    resolveTriggeredCommand,
} from './engine/turn';
import { isValidAnswer, validateCharacterSlot } from './engine/validators';

export { drawCard } from './engine/deck';
export { resolveMulligan, startMulligan } from './engine/mulligan';
export { nextPhase } from './engine/turn';

export function createInitialState(allCards: BaseCard[]): GameState {
    const state: GameState = {
        players: {
            P1: createPlayer('P1', allCards),
            P2: createPlayer('P2', allCards),
        },
        stack: [],
        logs: ['เริ่มเกมใหม่! Main Deck 30 ใบ, Command Deck 20 ใบ, เป้าหมาย 30 แต้ม'],
        turnNumber: 1,
        activePlayerId: 'P1',
        phase: 'MAIN',
        winnerId: null,
        pendingAction: null,
    };

    drawCard(state, 'P1', 5);
    drawCard(state, 'P2', 5);
    return state;
}

function executePlayCard(
    state: GameState,
    playerId: string,
    instanceId: string,
    slotIndex?: number
) {
    const player = state.players[playerId];
    if (!player) return;

    const idx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (idx === -1) return;
    const targetCard = player.hand[idx]!;

    if (targetCard.card.type === 'Character') {
        const check = validateCharacterSlot(state, player, slotIndex);
        if (!check.ok) return;
        const { targetSlot, existingUnit } = check;

        if (existingUnit) {
            discardUnitToZones(player, existingUnit);
            state.logs.push(
                `[${playerId}] ลงทับช่องที่ ${targetSlot + 1} (ทิ้ง ${existingUnit.character.card.name} และ Command เดิม)`
            );
            onCharacterOverwrite[existingUnit.character.card.id]?.({
                state,
                playerId,
                slotIndex: targetSlot,
                card: existingUnit.character,
            });
        }

        const [played] = player.hand.splice(idx, 1);
        if (!played) return;

        const newCmd = popTopCommand(state, player);
        const unit: UnitOnField = {
            instanceId: nextId('unit'),
            character: played,
            attachedCommand: newCmd,
            isRest: false,
            usedCmdThisTurn: false,
            overwrittenThisTurn: Boolean(existingUnit),
            summonedTurn: state.turnNumber,
        };
        player.slots[targetSlot] = unit;

        state.logs.push(
            `[${playerId}] ลง "${played.card.name}" ที่ช่อง ${targetSlot + 1}` +
                (newCmd ? ` → เปิดได้ Command "${newCmd.card.name}" (${newCmd.card.points ?? 1} แต้ม)` : '')
        );

        onCharacterPlay[played.card.id]?.({
            state,
            playerId,
            slotIndex: targetSlot,
            card: played,
        });

        if (newCmd?.card.isTrigger) {
            resolveTriggeredCommand(state, player, unit, targetSlot, newCmd);
            return;
        }

        if (newCmd) {
            onCommandPlay[newCmd.card.id]?.({
                state,
                playerId,
                slotIndex: targetSlot,
                card: newCmd,
            });
        }
        return;
    }

    const [played] = player.hand.splice(idx, 1);
    if (!played) return;
    player.discard.push(played);
    state.logs.push(`[${playerId}] ร่าย Skill "${played.card.name}"`);
    onSkillPlay[played.card.id]?.({ state, playerId, card: played });
}

export function playCard(
    state: GameState,
    playerId: string,
    instanceId: string,
    slotIndex?: number
) {
    if (slotIndex !== undefined && ![0, 1, 2].includes(slotIndex)) return;
    const player = state.players[playerId];
    if (state.winnerId || state.pendingAction) return;
    if (state.phase !== 'MAIN') {
        state.logs.push(`[${playerId}] เล่นการ์ดได้เฉพาะใน MAIN Phase เท่านั้น`);
        return;
    }
    if (!player) return;

    const targetCard = player.hand.find((c) => c.instanceId === instanceId);
    if (!targetCard) return;

    if (targetCard.card.type === 'Character') {
        const check = validateCharacterSlot(state, player, slotIndex);
        if (!check.ok) return;
    }

    const cost = targetCard.card.cost ?? 0;
    if (cost <= 0) {
        executePlayCard(state, playerId, instanceId, slotIndex);
        return;
    }

    const otherHandCards = player.hand.filter((c) => c.instanceId !== instanceId);
    if (otherHandCards.length < cost) {
        state.logs.push(
            `[${playerId}] การ์ดบนมือไม่พอจ่าย Cost สำหรับ "${targetCard.card.name}" (ต้องทิ้ง ${cost} ใบ)`
        );
        return;
    }

    const pendingId = nextId('cost');
    runtime(state).costJobs.set(pendingId, { playerId, instanceId, slotIndex, cost });
    state.pendingAction = {
        id: pendingId,
        type: 'SELECT_CARD',
        playerId,
        reason: `จ่าย Cost: เลือกทิ้งการ์ดบนมือ ${cost} ใบเพื่อใช้ "${targetCard.card.name}"`,
        options: otherHandCards.map((c) => ({
            instanceId: c.instanceId,
            name: c.card.name,
            subtitle: `${c.card.type} • Cost ${c.card.cost}`,
            text: c.card.text,
            color: c.card.color,
        })),
        minSelect: cost,
        maxSelect: cost,
        optional: true,
    };
}

export function resolvePendingAction(
    state: GameState,
    playerId: string,
    answer: PendingAnswer
) {
    const pending = state.pendingAction;
    if (!pending || pending.playerId !== playerId) return;
    if (!isValidAnswer(pending, answer)) return;

    if (resolveCostJob(state, pending.id, playerId, answer, executePlayCard)) return;
    resolveEffectPendingAction(state, playerId, answer);
}

export function resolveNext(state: GameState) {
    const item = state.stack.pop();
    if (!item) return null;
    state.logs.push(`Resolve: [${item.playerId}] ${item.effectText}`);
    return item;
}

export function toggleRest(state: GameState, playerId: string, slotIndex: number) {
    const player = state.players[playerId];
    const unit = player?.slots[slotIndex];
    if (!player || !unit) return;

    unit.isRest = !unit.isRest;
    state.logs.push(
        `[${playerId}] ช่อง ${slotIndex + 1} "${unit.character.card.name}" → ${unit.isRest ? 'Rest (พัก)' : 'Stand (พร้อม)'}`
    );

    if (unit.isRest && unit.attachedCommand) {
        const callbacks = createEffectContextCallbacks(state, player);
        onUnitRest[unit.attachedCommand.card.id]?.({
            state,
            playerId,
            slotIndex,
            card: unit.attachedCommand,
            ...callbacks,
        });
        runtime(state).queue.drain(state);
    }
}

export function replaceCommand(
    state: GameState,
    playerId: string,
    slotIndex: number,
    discardInstanceId: string
) {
    const player = state.players[playerId];
    const unit = player?.slots[slotIndex];
    if (state.winnerId || state.pendingAction) return;
    if (state.phase !== 'MAIN') {
        state.logs.push(`[${playerId}] เปลี่ยน Command ได้เฉพาะใน MAIN Phase เท่านั้น`);
        return;
    }
    if (!player || !unit || unit.isRest) return;

    const discarded = removeHandCardById(player, discardInstanceId);
    if (!discarded) return;

    player.discard.push(discarded);
    detachUnitCommand(player, unit);

    const newCmd = popTopCommand(state, player);
    unit.attachedCommand = newCmd;
    unit.isRest = true;
    unit.usedCmdThisTurn = false;

    state.logs.push(
        `[${playerId}] ทิ้ง "${discarded.card.name}" + Rest ช่อง ${slotIndex + 1} เพื่อเปลี่ยน Command` +
            (newCmd ? ` → ได้ "${newCmd.card.name}" (${newCmd.card.points ?? 1} แต้ม)` : '')
    );

    if (newCmd?.card.isTrigger) {
        resolveTriggeredCommand(state, player, unit, slotIndex, newCmd);
        return;
    }

    if (newCmd) {
        onCommandPlay[newCmd.card.id]?.({ state, playerId, slotIndex, card: newCmd });
    }
}

export function activateCommand(state: GameState, playerId: string, slotIndex: number) {
    if (state.winnerId || state.pendingAction) return;
    if (state.activePlayerId !== playerId) {
        state.logs.push(`[${playerId}] สั่งใช้ Command ได้เฉพาะในเทิร์นของตัวเอง`);
        return;
    }
    if (state.phase !== 'MAIN') {
        state.logs.push(`[${playerId}] สั่งใช้ Command ได้เฉพาะใน MAIN Phase เท่านั้น`);
        return;
    }

    const player = state.players[playerId];
    const unit = player?.slots[slotIndex];
    if (!player || !unit || !unit.attachedCommand) return;

    if (unit.usedCmdThisTurn) {
        state.logs.push(`[${playerId}] Command ในช่อง ${slotIndex + 1} ถูกใช้ไปแล้วในเทิร์นนี้`);
        return;
    }

    const cmd = unit.attachedCommand;
    const handler = onCommandActivate[cmd.card.id];
    if (!handler) {
        state.logs.push(`[${playerId}] ${cmd.card.id} ไม่มีเอฟเฟกต์ Activate ในระบบ`);
        return;
    }

    if (cmd.card.id === 'CMD_10' && unit.isRest) {
        state.logs.push(`[${playerId}] CMD_10: ต้องให้ตัวละครยืน (Stand) ก่อนสั่งใช้`);
        return;
    }

    unit.usedCmdThisTurn = true;
    const callbacks = createEffectContextCallbacks(state, player);
    handler({
        state,
        playerId,
        slotIndex,
        card: cmd,
        ...callbacks,
    });
}

export function discardUnit(state: GameState, playerId: string, slotIndex: number) {
    const player = state.players[playerId];
    const unit = player?.slots[slotIndex];
    if (!player || !unit) return;
    discardUnitToZones(player, unit);
    player.slots[slotIndex] = null;
    state.logs.push(`[${playerId}] ทิ้ง Character ช่อง ${slotIndex + 1} "${unit.character.card.name}"`);
}

export function discardFromHand(state: GameState, playerId: string, instanceId: string) {
    const player = state.players[playerId];
    if (!player) return;
    const removed = removeHandCardById(player, instanceId);
    if (!removed) return;
    player.discard.push(removed);
    state.logs.push(`[${playerId}] ทิ้งการ์ดจากมือ: ${removed.card.name}`);
}

export function attackUnit(state: GameState, attackerPlayerId: string, slotIndex: number) {
    if (state.winnerId || state.pendingAction) return;
    if (state.phase !== 'ATTACK') {
        state.logs.push(`[${attackerPlayerId}] โจมตีได้เฉพาะใน ATTACK Phase เท่านั้น`);
        return;
    }
    resolveAttackWithReactions(state, attackerPlayerId, slotIndex, (pid) => {
        const p = state.players[pid];
        return p ? popTopCommand(state, p) : null;
    });
}