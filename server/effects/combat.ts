import type { CardInstance, GameState } from '../../shared/types';
import { enqueueCommandDropCascade } from './cascade';
import {
    detachAttachedCommand,
    discardHandById,
    getOpponentId,
    setPendingPrompt,
    toCardOption,
} from './helpers';
import { onUnitRest } from './registry';

function promptDiscardTwoCards(
    state: GameState,
    playerId: string,
    reasons: [string, string],
    onSkip: () => void,
    onConfirmed: () => void
) {
    const player = state.players[playerId];
    if (!player || player.hand.length < 2) {
        onSkip();
        return;
    }

    setPendingPrompt(
        state,
        {
            type: 'SELECT_CARD',
            playerId,
            reason: reasons[0],
            options: player.hand.map(toCardOption),
            minSelect: 1,
            maxSelect: 1,
            optional: true,
        },
        (ans1) => {
            if (ans1.skip || !ans1.cardInstanceIds?.[0]) {
                onSkip();
                return;
            }
            discardHandById(state, playerId, ans1.cardInstanceIds[0]);

            setPendingPrompt(
                state,
                {
                    type: 'SELECT_CARD',
                    playerId,
                    reason: reasons[1],
                    options: player.hand.map(toCardOption),
                    minSelect: 1,
                    maxSelect: 1,
                },
                (ans2) => {
                    if (ans2.cardInstanceIds?.[0]) {
                        discardHandById(state, playerId, ans2.cardInstanceIds[0]);
                    }
                    onConfirmed();
                }
            );
        }
    );
}

export function resolveAttackWithReactions(
    state: GameState,
    attackerPlayerId: string,
    attackerSlotIndex: number,
    popTopCommandFor: (pid: string) => CardInstance | null
) {
    const defenderPlayerId = getOpponentId(state, attackerPlayerId);
    const attackerPlayer = state.players[attackerPlayerId];
    const defenderPlayer = defenderPlayerId ? state.players[defenderPlayerId] : undefined;
    if (!defenderPlayerId || !attackerPlayer || !defenderPlayer) return;

    const attacker = attackerPlayer.slots[attackerSlotIndex];
    const initialDefender = defenderPlayer.slots[attackerSlotIndex];
    if (!attacker || attacker.isRest || !initialDefender) return;

    const executeHit = (targetSlotIndex: number) => {
        const defender = defenderPlayer.slots[targetSlotIndex];
        if (!defender) return;

        const hasAegis = defender.attachedCommand?.card.id === 'CMD_11';
        const atkElements = attacker.character.card.attackElements ?? [attacker.character.card.color];
        const defWeaknesses = defender.character.card.weaknesses ?? [];
        const matchedElements = hasAegis
            ? []
            : atkElements.filter((el) => defWeaknesses.includes(el));
        const isWeak = matchedElements.length > 0;

        const finalizeHit = (guardedByCmd12: boolean) => {
            if (guardedByCmd12) {
                defender.isRest = false;
                state.logs.push(
                    `[${defenderPlayerId}] 🛡️ CMD_12 ทำงาน: "${defender.character.card.name}" ยืน Stand และไม่เสีย Command!`
                );
                return;
            }

            defender.isRest = true;
            if (isWeak) {
                const droppedCmd = detachAttachedCommand(state, defenderPlayerId, targetSlotIndex);
                const cmdMsg = droppedCmd ? ` + Command "${droppedCmd.card.name}" หลุดลงดรอป!` : '';

                // ตี Command หลุดสำเร็จ → ผู้โจมตี Stand กลับมาได้ 1 ครั้งต่อเทิร์น
                const attackerExt = attacker as typeof attacker & { usedBonusStandTurn?: number };
                let bonusStandMsg = '';
                if (droppedCmd && attackerExt.usedBonusStandTurn !== state.turnNumber) {
                    attacker.isRest = false;
                    attackerExt.usedBonusStandTurn = state.turnNumber;
                    bonusStandMsg = ' → ผู้โจมตี Stand กลับมาได้ (1/เทิร์น)!';
                }

                state.logs.push(
                    `[${attackerPlayerId}] ⚔️ ช่อง ${targetSlotIndex + 1}: "${attacker.character.card.name}" ตี "${defender.character.card.name}" ด้วยธาตุ [${matchedElements.join(', ')}] → แพ้ทาง! เป้าหมายติด Rest${cmdMsg}${bonusStandMsg}`
                );
                if (droppedCmd) {
                    enqueueCommandDropCascade(state, defenderPlayerId, targetSlotIndex, droppedCmd);
                }
            } else {
                const aegisNote = hasAegis ? ' (ติด Aegis CMD_11 กันแพ้ทาง)' : '';
                state.logs.push(
                    `[${attackerPlayerId}] ⚔️ ช่อง ${targetSlotIndex + 1}: "${attacker.character.card.name}" ตี "${defender.character.card.name}" ด้วยธาตุ [${atkElements.join(', ')}] → ไม่แพ้ทาง${aegisNote}`
                );
            }
        };

        if (defender.attachedCommand?.card.id === 'CMD_12' && defenderPlayer.hand.length >= 2) {
            promptDiscardTwoCards(
                state,
                defenderPlayerId,
                [
                    'CMD_12 (1/2): ทิ้งการ์ดใบที่ 1/2 เพื่อ Stand และกันเสีย Command (หรือกดข้าม)',
                    'CMD_12 (2/2): เลือกทิ้งการ์ดใบที่ 2/2 เพื่อยืน Stand',
                ],
                () => finalizeHit(false),
                () => finalizeHit(true)
            );
            return;
        }

        finalizeHit(false);
    };

    attacker.isRest = true;
    if (attacker.attachedCommand) {
        onUnitRest[attacker.attachedCommand.card.id]?.({
            state,
            playerId: attackerPlayerId,
            slotIndex: attackerSlotIndex,
            card: attacker.attachedCommand,
            popTopCommand: () => popTopCommandFor(attackerPlayerId),
        });
    }

    const bodyguardSlot = defenderPlayer.slots.findIndex(
        (u, idx) =>
            u !== null &&
            Math.abs(idx - attackerSlotIndex) === 1 &&
            u.character.card.id === 'CHAR_06'
    );

    if (bodyguardSlot !== -1 && defenderPlayer.hand.length >= 2) {
        promptDiscardTwoCards(
            state,
            defenderPlayerId,
            [
                `CHAR_06 (Bodyguard): ทิ้งมือใบที่ 1/2 เพื่อย้ายเป้าโจมตีไปที่ช่อง ${bodyguardSlot + 1} (หรือกดข้าม)`,
                `CHAR_06 (Bodyguard): ทิ้งมือใบที่ 2/2 เพื่อยืนยันย้ายเป้า`,
            ],
            () => executeHit(attackerSlotIndex),
            () => {
                state.logs.push(
                    `[${defenderPlayerId}] 🛡️ CHAR_06 ทำงาน: ย้ายเป้าการโจมตีไปที่ช่อง ${bodyguardSlot + 1}!`
                );
                executeHit(bodyguardSlot);
            }
        );
        return;
    }

    executeHit(attackerSlotIndex);
}