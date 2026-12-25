import type { CardInstance, GameState } from '../../shared/types';
import { runtime } from '../runtime';
import {
    detachAttachedCommand,
    drawCards,
    getOpponentId,
    setPendingPrompt,
    toCardOption,
} from './helpers';
import type { EffectContext } from './types';

type DroppedCommandRecord = {
    slotIndex: number;
    cmd: CardInstance;
};

// ผูก hook จาก registry แบบ lazy เพื่อหลีกเลี่ยง circular import ตอนโหลดโมดูล
type CascadeHooks = {
    onCommandPlay: Record<string, (ctx: EffectContext) => void>;
    onCommandTrigger: Record<string, (ctx: EffectContext) => boolean | void>;
    onCommandDrop: Record<string, (ctx: EffectContext) => void>;
    onUnitCommandDropped: Record<string, (ctx: EffectContext) => void>;
    onEndTurnUnit: Record<string, (ctx: EffectContext) => void>;
};

let hooksRef: CascadeHooks | null = null;

export function bindCascadeHooks(hooks: CascadeHooks) {
    hooksRef = hooks;
}

export function enqueueCommandDropCascade(
    state: GameState,
    ownerId: string,
    slotIndex: number,
    droppedCmd: CardInstance,
    onEndTurn?: () => void
) {
    const owner = state.players[ownerId];
    if (!owner || !hooksRef) return;

    const expectedCharId = owner.slots[slotIndex]?.character.card.id;

    const onDrop = hooksRef.onCommandDrop[droppedCmd.card.id];
    if (onDrop) {
        runtime(state).queue.enqueue(
            state,
            {
                sourceKind: 'ON_LEAVE',
                controllerId: ownerId,
                originOwnerId: ownerId,
                slotIndex,
                run: () => onDrop({ state, playerId: ownerId, slotIndex, card: droppedCmd }),
            },
            onEndTurn
        );
    }

    if (expectedCharId) {
        const onUnitDrop = hooksRef.onUnitCommandDropped[expectedCharId];
        if (onUnitDrop) {
            runtime(state).queue.enqueue(
                state,
                {
                    sourceKind: 'CASCADE',
                    controllerId: ownerId,
                    originOwnerId: ownerId,
                    slotIndex,
                    run: () => {
                        const stillAlive = owner.slots[slotIndex];
                        if (!stillAlive || stillAlive.character.card.id !== expectedCharId) return;
                        onUnitDrop({ state, playerId: ownerId, slotIndex, card: droppedCmd });
                    },
                },
                onEndTurn
            );
        }
    }
}

export function enqueueEndTurnUnitEffects(state: GameState, playerId: string) {
    const player = state.players[playerId];
    if (!player || !hooksRef) return;

    player.slots.forEach((unit, slotIndex) => {
        if (!unit) return;
        const hook = hooksRef!.onEndTurnUnit[unit.character.card.id];
        if (!hook) return;

        runtime(state).queue.enqueue(state, {
            sourceKind: 'END_TURN',
            controllerId: playerId,
            originOwnerId: playerId,
            slotIndex,
            run: () => hook({ state, playerId, slotIndex, card: unit.attachedCommand ?? undefined }),
        });
    });
}

export function clearOpponentCommandsAndEndTurn({
    state,
    playerId,
    card,
    endTurn,
}: EffectContext): boolean {
    const oppId = getOpponentId(state, playerId);
    const opp = oppId ? state.players[oppId] : undefined;
    if (!oppId || !opp) return false;

    const droppedCommands: DroppedCommandRecord[] = [];
    opp.slots.forEach((unit, slotIndex) => {
        if (!unit?.attachedCommand) return;
        const cmd = detachAttachedCommand(state, oppId, slotIndex);
        if (cmd) droppedCommands.push({ slotIndex, cmd });
    });

    const label = card ? `${card.card.id} (${card.card.name})` : 'Trigger ล้าง Command';
    state.logs.push(
        `[${playerId}] 💥 ${label} ทำงาน: ถอด Command ของ ${oppId} ${droppedCommands.length} ใบลงดรอป` +
            (endTurn ? ' และบังคับจบเทิร์น' : ' (รอจบเทิร์นหลังลูปเริ่มเทิร์น)')
    );

    const finishTurn = () => {
        if (endTurn) endTurn();
        else if (state.phase !== 'START') state.phase = 'END';
    };

    runtime(state).queue.requestEndTurn(finishTurn);

    for (const { slotIndex, cmd } of droppedCommands) {
        enqueueCommandDropCascade(state, oppId, slotIndex, cmd, finishTurn);
    }

    runtime(state).queue.drain(state, finishTurn);
    return true;
}

export function applyRevealedCommand(
    ctx: EffectContext,
    slotIndex: number,
    newCmd: CardInstance | null
) {
    if (!newCmd || !hooksRef) return;
    const { state, playerId, popTopCommand, endTurn, resolveTrigger } = ctx;

    if (newCmd.card.isTrigger) {
        if (resolveTrigger) {
            resolveTrigger(slotIndex, newCmd);
            return;
        }
        const player = state.players[playerId];
        const unit = player?.slots[slotIndex];
        if (!player || !unit) return;

        const trigPoints = newCmd.card.points ?? 5;
        player.score += trigPoints;
        player.commandDiscard.push(newCmd);
        unit.attachedCommand = null;

        const handled = hooksRef.onCommandTrigger[newCmd.card.id]?.({
            state,
            playerId,
            slotIndex,
            card: newCmd,
            popTopCommand,
            endTurn,
        });

        if (!handled) {
            state.logs.push(
                `[${playerId}] ⚡ TRIGGER! "${newCmd.card.name}" ได้ +${trigPoints} แต้มทันที (รวม ${player.score}/${player.targetScore}) → หลุดลง Command Drop และตัดจบเทิร์น!`
            );
            if (endTurn) endTurn();
            else state.phase = 'END';
        }
        return;
    }

    hooksRef.onCommandPlay[newCmd.card.id]?.({
        state,
        playerId,
        slotIndex,
        card: newCmd,
        popTopCommand,
        endTurn,
        resolveTrigger,
    });
}

// ใช้ drawCards/setPendingPrompt/toCardOption เฉพาะเมื่อขยายต่อในอนาคต
export { drawCards, setPendingPrompt, toCardOption };