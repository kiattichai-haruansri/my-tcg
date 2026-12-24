import type { CardInstance } from '../../shared/types';
import {
    applyRevealedCommand,
    bindCascadeHooks,
    clearOpponentCommandsAndEndTurn,
    enqueueCommandDropCascade,
} from './cascade';
import {
    destroyUnitAtSlot,
    detachAttachedCommand,
    discardHandById,
    drawCards,
    getOpponentId,
    getSlotOptions,
    resolveDrawOneDiscardOne,
    setPendingPrompt,
    shuffleArray,
    swapCharactersBetweenSlots,
    toCardOption,
    swapUnitColorAndElements
} from './helpers';
import type { EffectContext } from './types';

export const ACTIVATABLE_COMMANDS = new Set(['CMD_08', 'CMD_09', 'CMD_10']);

export const onCommandPlay: Record<string, (ctx: EffectContext) => void> = {
    CMD_04: ({ state, playerId }) => {
        drawCards(state, playerId, 2);
        state.logs.push(`[${playerId}] ✨ CMD_04 ทำงาน: จั่วการ์ด 2 ใบ`);
    },
    CMD_05: ({ state, playerId }) => {
        drawCards(state, playerId, 1);
        state.logs.push(`[${playerId}] ✨ CMD_05 ทำงาน: จั่วการ์ด 1 ใบ`);
    },
};

export const onCommandTrigger: Record<string, (ctx: EffectContext) => boolean | void> = {
    CMD_TRIG_02: (ctx) => clearOpponentCommandsAndEndTurn(ctx),
};

export const onCommandDrop: Record<string, (ctx: EffectContext) => void> = {
    CMD_07: ({ state, playerId, slotIndex }) => {
        if (slotIndex === undefined) return;
        const unit = destroyUnitAtSlot(state, playerId, slotIndex);
        if (!unit) return;
        state.logs.push(
            `[${playerId}] 💥 CMD_07 ทำงาน: พา "${unit.character.card.name}" ลงสุสานไปด้วย!`
        );
    },
    CMD_06: ({ state, playerId, slotIndex }) => {
        if (slotIndex === undefined) return;
        const player = state.players[playerId];
        if (!player || !player.slots[slotIndex]) return;

        const valid = player.commandDiscard.filter((c) => (c.card.points ?? 1) <= 1);
        if (valid.length === 0) {
            state.logs.push(`[${playerId}] CMD_06: ไม่มี Command ไม่เกิน 1 แต้มในดรอปให้กู้`);
            return;
        }

        setPendingPrompt(
            state,
            {
                type: 'SELECT_CARD',
                playerId,
                reason: 'CMD_06: เลือก Command จากดรอปไม่เกิน 1 แต้มมาติดแทน (หรือกดข้าม)',
                options: valid.map(toCardOption),
                minSelect: 1,
                maxSelect: 1,
                optional: true,
            },
            (ans) => {
                if (ans.skip || !ans.cardInstanceIds?.[0]) {
                    state.logs.push(`[${playerId}] ข้ามการกู้ Command`);
                    return;
                }
                const targetId = ans.cardInstanceIds[0];
                const idx = player.commandDiscard.findIndex((c) => c.instanceId === targetId);
                const unit = player.slots[slotIndex];
                if (idx === -1 || !unit) return;

                detachAttachedCommand(state, playerId, slotIndex);
                const [salvaged] = player.commandDiscard.splice(idx, 1);
                if (salvaged) {
                    unit.attachedCommand = salvaged;
                    state.logs.push(
                        `[${playerId}] กู้ Command "${salvaged.card.name}" มาติดที่ช่อง ${slotIndex + 1}`
                    );
                }
            }
        );
    },
};

export const onUnitCommandDropped: Record<string, (ctx: EffectContext) => void> = {
    CHAR_04: ({ state, playerId, slotIndex, card }) => {
        if (slotIndex === undefined || !card) return;
        const player = state.players[playerId];
        if (!player || !player.slots[slotIndex] || player.hand.length === 0) return;

        setPendingPrompt(
            state,
            {
                type: 'SELECT_CARD',
                playerId,
                reason: `CHAR_04: ทิ้งมือ 1 ใบ เพื่อนำ "${card.card.name}" กลับมาติดยูนิตนี้`,
                options: player.hand.map(toCardOption),
                minSelect: 1,
                maxSelect: 1,
                optional: true,
            },
            (ans) => {
                if (ans.skip || !ans.cardInstanceIds?.[0]) {
                    state.logs.push(`[${playerId}] ข้ามการกู้ Command ด้วย CHAR_04`);
                    return;
                }
                const cmdIdx = player.commandDiscard.findIndex((c) => c.instanceId === card.instanceId);
                const unit = player.slots[slotIndex];
                if (cmdIdx === -1 || !unit) return;

                const discarded = discardHandById(state, playerId, ans.cardInstanceIds[0]);
                if (!discarded) return;

                detachAttachedCommand(state, playerId, slotIndex);
                const [recovered] = player.commandDiscard.splice(cmdIdx, 1);
                if (recovered) {
                    unit.attachedCommand = recovered;
                    state.logs.push(
                        `[${playerId}] CHAR_04: ทิ้ง "${discarded.card.name}" เพื่อกู้ "${recovered.card.name}" กลับมา`
                    );
                }
            }
        );
    },
};

export const onUnitRest: Record<string, (ctx: EffectContext) => void> = {
    CMD_03: (ctx) => {
        const { state, playerId, slotIndex, popTopCommand } = ctx;
        if (slotIndex === undefined || !popTopCommand) return;
        const unit = state.players[playerId]?.slots[slotIndex];
        if (!unit?.attachedCommand) return;

        const oldCmd = detachAttachedCommand(state, playerId, slotIndex);
        const newCmd = popTopCommand();
        unit.attachedCommand = newCmd;

        state.logs.push(
            `[${playerId}] ✨ CMD_03 ทำงาน: ติด Rest → ส่ง "${oldCmd?.card.name ?? ''}" ลงดรอป` +
            (newCmd ? ` และเปิด "${newCmd.card.name}" (${newCmd.card.points ?? 1} แต้ม) มาแทน` : '')
        );
        applyRevealedCommand(ctx, slotIndex, newCmd);
    },
};

export const onCharacterOverwrite: Record<string, (ctx: EffectContext) => void> = {
    CHAR_07: ({ state, playerId }) => {
        drawCards(state, playerId, 1);
        state.logs.push(`[${playerId}] ✨ CHAR_07 ทำงาน: ถูกลงทับ → จั่วการ์ด 1 ใบ`);
    },
};

export const onCharacterPlay: Record<string, (ctx: EffectContext) => void> = {
    CHAR_03: ({ state, playerId }) => resolveDrawOneDiscardOne(state, playerId, 'CHAR_03'),
    CHAR_05: ({ state, playerId, slotIndex }) => {
        const opts = getSlotOptions(
            state,
            (ownerId, idx) => ownerId === playerId && idx !== slotIndex
        );
        if (opts.length < 2) {
            state.logs.push(`[${playerId}] CHAR_05: ไม่มีตัวละครอื่นครบ 2 ตัวให้สลับตำแหน่ง`);
            return;
        }
        setPendingPrompt(
            state,
            {
                type: 'SELECT_SLOTS',
                playerId,
                reason: 'CHAR_05: เลือก Character ตัวอื่น 2 ช่องเพื่อสลับตำแหน่ง (Command ไม่ตาม)',
                options: opts,
                selectCount: 2,
            },
            (ans) => {
                const [a, b] = ans.slots ?? [];
                if (!a || !b) return;
                if (swapCharactersBetweenSlots(state, playerId, a.slotIndex, b.slotIndex)) {
                    state.logs.push(
                        `[${playerId}] 🔄 สลับตำแหน่งช่อง ${a.slotIndex + 1} ↔ ช่อง ${b.slotIndex + 1} (Command ไม่ตาม)`
                    );
                }
            }
        );
    },
};

export const onEndTurnUnit: Record<string, (ctx: EffectContext) => void> = {
    CHAR_08: ({ state, playerId, slotIndex }) => {
        if (slotIndex === undefined) return;
        const player = state.players[playerId];
        const unit = player?.slots[slotIndex];
        if (!player || !unit || !unit.isRest) return;
        player.score += 1;
        state.logs.push(
            `[${playerId}] ✨ CHAR_08 ทำงาน: ติด Rest ตอนจบเทิร์น → +1 แต้ม (รวม ${player.score})`
        );
    },
};

export const onSkillPlay: Record<string, (ctx: EffectContext) => void> = {
    SKL_01: ({ state, playerId }) => {
        const sacOpts = getSlotOptions(state, (ownerId) => ownerId === playerId, 'CHAR');
        if (sacOpts.length === 0) {
            state.logs.push(`[${playerId}] SKL_01: ไม่มี Character บนสนามให้สังเวย`);
            return;
        }
        setPendingPrompt(
            state,
            {
                type: 'SELECT_SLOTS',
                playerId,
                reason: 'SKL_01 (1/2): เลือก Character ของเรา 1 ใบเพื่อส่งลงสุสาน',
                options: sacOpts,
                selectCount: 1,
            },
            (ans) => {
                const picked = ans.slots?.[0];
                if (!picked) return;
                const unit = destroyUnitAtSlot(state, picked.ownerId, picked.slotIndex);
                if (!unit) return;
                state.logs.push(
                    `[${playerId}] SKL_01: สังเวย "${unit.character.card.name}" (ช่อง ${picked.slotIndex + 1})`
                );

                const cmdOpts = getSlotOptions(
                    state,
                    (o, i) => Boolean(state.players[o]?.slots[i]?.attachedCommand),
                    'CMD'
                );
                if (cmdOpts.length === 0) {
                    state.logs.push(`[${playerId}] SKL_01: ไม่มี Command บนสนามให้ส่งลงดรอป`);
                    return;
                }
                setPendingPrompt(
                    state,
                    {
                        type: 'SELECT_SLOTS',
                        playerId,
                        reason: 'SKL_01 (2/2): เลือก Command 1 ใบบนสนาม (เราหรือคู่แข่ง) ส่งลงดรอป',
                        options: cmdOpts,
                        selectCount: 1,
                    },
                    (ans2) => {
                        const target = ans2.slots?.[0];
                        if (!target) return;
                        const dropped = detachAttachedCommand(state, target.ownerId, target.slotIndex);
                        if (!dropped) return;
                        state.logs.push(
                            `[${playerId}] SKL_01: สไนป์ Command "${dropped.card.name}" ของ ${target.ownerId} ลงดรอป!`
                        );
                        enqueueCommandDropCascade(state, target.ownerId, target.slotIndex, dropped);
                    }
                );
            }
        );
    },
    SKL_02: ({ state, playerId }) => resolveDrawOneDiscardOne(state, playerId, 'SKL_02'),
    SKL_03: ({ state, playerId }) => {
        const opts = getSlotOptions(state, (ownerId) => ownerId === playerId, 'CHAR');
        if (opts.length < 2) {
            state.logs.push(`[${playerId}] SKL_03: ต้องมีตัวละครอย่างน้อย 2 ตัวบนสนามจึงจะสลับได้`);
            return;
        }
        setPendingPrompt(
            state,
            {
                type: 'SELECT_SLOTS',
                playerId,
                reason: 'SKL_03: เลือก Character 2 ช่องเพื่อสลับตำแหน่ง (Command ไม่ตาม)',
                options: opts,
                selectCount: 2,
            },
            (ans) => {
                const [a, b] = ans.slots ?? [];
                if (!a || !b) return;
                if (swapCharactersBetweenSlots(state, playerId, a.slotIndex, b.slotIndex)) {
                    state.logs.push(
                        `[${playerId}] 🔄 สลับตำแหน่งช่อง ${a.slotIndex + 1} ↔ ช่อง ${b.slotIndex + 1} (Command ไม่ตาม)`
                    );
                }
            }
        );
    },
    SKL_04: ({ state, playerId }) => {
        const oppId = getOpponentId(state, playerId);
        const opp = oppId ? state.players[oppId] : undefined;
        if (!oppId || !opp) return;
        opp.endTurnScorePenalty = (opp.endTurnScorePenalty ?? 0) + 1;
        state.logs.push(
            `[${playerId}] 🛡️ SKL_04 ทำงาน: เทิร์นถัดไป ${oppId} จะได้รับแต้มจบเทิร์น -1 (สะสม -${opp.endTurnScorePenalty})`
        );
    },
    SKL_05: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        const charCount = player.slots.filter((s) => s !== null).length;
        const drawAmount = charCount >= 3 ? 2 : 1;
        drawCards(state, playerId, drawAmount);
        state.logs.push(
            `[${playerId}] ✨ SKL_05 ทำงาน: มีตัวละคร ${charCount} ตัว → จั่วการ์ด ${drawAmount} ใบ`
        );
    },
    SKL_06: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        player.mainDeck = shuffleArray(player.mainDeck);
        drawCards(state, playerId, 1);
        state.logs.push(`[${playerId}] 🔀 SKL_06: สับ Main Deck และจั่ว 1 ใบ`);
    },
    SKL_07: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        player.commandDeck = shuffleArray(player.commandDeck);
        state.logs.push(`[${playerId}] 🔀 SKL_07: สับ Command Deck แล้ว`);
    },
    SKL_08: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        if (player.discard.length === 0) {
            state.logs.push(`[${playerId}] SKL_08: สุสาน Main ว่างเปล่า รีกองไม่ได้`);
            return;
        }
        player.mainDeck = shuffleArray([...player.mainDeck, ...player.discard]);
        player.discard = [];
        state.logs.push(`[${playerId}] ♻️ SKL_08: รีกอง Main Deck จากสุสานเรียบร้อย`);
    },
    SKL_09: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        if (player.commandDiscard.length === 0) {
            state.logs.push(`[${playerId}] SKL_09: Command Drop ว่างเปล่า รีกองไม่ได้`);
            return;
        }
        player.commandDeck = shuffleArray([...player.commandDeck, ...player.commandDiscard]);
        player.commandDiscard = [];
        state.logs.push(`[${playerId}] ♻️ SKL_09: รีกอง Command Deck จาก Command Drop เรียบร้อย`);
    },
    SKL_10: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player || player.hand.length === 0) return;

        const maxReturn = Math.min(2, player.hand.length);
        setPendingPrompt(
            state,
            {
                type: 'SELECT_CARD',
                playerId,
                reason: `SKL_10: เลือกการ์ดบนมือ 1-${maxReturn} ใบเพื่อสับกลับ Main Deck แล้วจั่วใหม่`,
                options: player.hand.map(toCardOption),
                minSelect: 1,
                maxSelect: maxReturn,
                optional: true,
            },
            (ans) => {
                if (ans.skip) {
                    state.logs.push(`[${playerId}] SKL_10: ข้ามการคืนการ์ด`);
                    return;
                }
                const ids = (ans.cardInstanceIds ?? []).slice(0, maxReturn);
                if (ids.length === 0) return;

                const returned: CardInstance[] = [];
                for (const id of ids) {
                    const idx = player.hand.findIndex((c) => c.instanceId === id);
                    if (idx !== -1) {
                        const [removed] = player.hand.splice(idx, 1);
                        if (removed) returned.push(removed);
                    }
                }
                if (returned.length === 0) return;

                player.mainDeck = shuffleArray([...player.mainDeck, ...returned]);
                drawCards(state, playerId, returned.length);
                state.logs.push(
                    `[${playerId}] SKL_10: คืน ${returned.length} ใบสับเข้ากองและจั่วใหม่เท่ากัน`
                );
            }
        );
    },
    SKL_11: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        const restSlotIdx = player.slots.findIndex((u) => u && u.isRest);
        if (restSlotIdx === -1) {
            state.logs.push(`[${playerId}] SKL_11: ไม่มี Character ที่ติด Rest ให้ Stand`);
            return;
        }
        const unit = player.slots[restSlotIdx]!;
        unit.isRest = false;
        state.logs.push(
            `[${playerId}] SKL_11: Stand "${unit.character.card.name}" ที่ช่อง ${restSlotIdx + 1}`
        );
    },
    SKL_12: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player || player.mainDeck.length === 0) return;

        const peekCount = Math.min(2, player.mainDeck.length);
        const topCards: CardInstance[] = [];
        for (let i = 0; i < peekCount; i++) {
            const c = player.mainDeck.pop();
            if (c) topCards.push(c);
        }

        if (topCards.length === 1) {
            player.mainDeck.push(topCards[0]!);
            state.logs.push(`[${playerId}] SKL_12: กองเหลือ 1 ใบ เก็บไว้บนสุด`);
            return;
        }

        setPendingPrompt(
            state,
            {
                type: 'SELECT_CARD',
                playerId,
                reason: 'SKL_12: เลือก 1 ใบเพื่อเก็บไว้บนสุดของ Main Deck (อีกใบจะถูกทิ้งลงสุสาน)',
                options: topCards.map(toCardOption),
                minSelect: 1,
                maxSelect: 1,
                optional: false,
            },
            (ans) => {
                const keepId = ans.cardInstanceIds?.[0];
                const keepCard = topCards.find((c) => c.instanceId === keepId) ?? topCards[0]!;
                const millCard = topCards.find((c) => c.instanceId !== keepCard.instanceId);

                if (millCard) player.discard.push(millCard);
                player.mainDeck.push(keepCard);
                state.logs.push(
                    `[${playerId}] SKL_12: เก็บ "${keepCard.card.name}" ไว้บนสุด` +
                    (millCard ? ` และทิ้ง "${millCard.card.name}" ลงสุสาน` : '')
                );
            }
        );
    },
    SKL_13: ({ state, playerId }) => {
        const opts = getSlotOptions(state, () => true, 'CHAR');
        if (opts.length === 0) {
            state.logs.push(`[${playerId}] SKL_13: ไม่มีตัวละครบนสนามให้เลือก`);
            return;
        }
        setPendingPrompt(
            state,
            {
                type: 'SELECT_SLOTS',
                playerId,
                reason: 'SKL_13: เลือกตัวละครบนสนาม 1 ตัวเพื่อสลับธาตุโจมตีกับจุดอ่อนจนจบเทิร์น',
                options: opts,
                selectCount: 1,
            },
            (ans) => {
                const picked = ans.slots?.[0];
                if (!picked) return;
                swapUnitColorAndElements(state, picked.ownerId, picked.slotIndex, 1);
            }
        );
    },
};

export const onCommandActivate: Record<string, (ctx: EffectContext) => void> = {
    CMD_08: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        const topCard = player.commandDeck[player.commandDeck.length - 1];
        if (!topCard) {
            state.logs.push(`[${playerId}] CMD_08: กอง Command ว่างเปล่า ไม่มีให้ดู`);
            return;
        }
        state.logs.push(`[${playerId}] ✨ CMD_08 ทำงาน: แอบดูท็อปกอง Command`);
        setPendingPrompt(
            state,
            {
                type: 'INFO_VIEW',
                playerId,
                reason: 'CMD_08: ใบบนสุดของ Command Deck คือการ์ดใบนี้',
                card: toCardOption(topCard),
            },
            () => { }
        );
    },
    CMD_09: (ctx) => {
        const { state, playerId, popTopCommand } = ctx;
        if (!popTopCommand) return;
        const opts = getSlotOptions(
            state,
            (o, i) => o === playerId && Boolean(state.players[o]?.slots[i]?.attachedCommand),
            'CMD'
        );
        if (opts.length === 0) {
            state.logs.push(`[${playerId}] CMD_09: ไม่มี Command บนสนามให้เลือก`);
            return;
        }
        setPendingPrompt(
            state,
            {
                type: 'SELECT_SLOTS',
                playerId,
                reason: 'CMD_09: เลือก Command ของเรา 1 ใบบนสนามส่งลงดรอป แล้วเปิดท็อปกองมาแทน',
                options: opts,
                selectCount: 1,
            },
            (ans) => {
                const picked = ans.slots?.[0];
                if (!picked) return;
                const unit = state.players[playerId]?.slots[picked.slotIndex];
                if (!unit?.attachedCommand) return;

                const oldCmd = detachAttachedCommand(state, playerId, picked.slotIndex);
                const newCmd = popTopCommand();
                unit.attachedCommand = newCmd;

                state.logs.push(
                    `[${playerId}] CMD_09: ส่ง "${oldCmd?.card.name ?? ''}" ลงดรอป` +
                    (newCmd ? ` → เปิด "${newCmd.card.name}" (${newCmd.card.points ?? 1} แต้ม) มาแทน` : '')
                );
                applyRevealedCommand(ctx, picked.slotIndex, newCmd);
            }
        );
    },
    CMD_10: ({ state, playerId, slotIndex }) => {
        if (slotIndex === undefined) return;
        const player = state.players[playerId];
        const unit = player?.slots[slotIndex];
        if (!player || !unit) return;

        const oppId = getOpponentId(state, playerId);
        if (!oppId) return;
        const opts = getSlotOptions(
            state,
            (o, i) => o === oppId && Boolean(state.players[o]?.slots[i]?.attachedCommand),
            'CMD'
        );
        if (opts.length === 0) {
            state.logs.push(`[${playerId}] CMD_10: คู่แข่งไม่มี Command บนสนามให้สไนป์`);
            return;
        }

        unit.isRest = true;
        state.logs.push(
            `[${playerId}] ✨ CMD_10 ทำงาน: Rest "${unit.character.card.name}" → รอเลือกสไนป์ Command คู่แข่ง`
        );
        setPendingPrompt(
            state,
            {
                type: 'SELECT_SLOTS',
                playerId,
                reason: 'CMD_10: เลือก Command ของฝั่งตรงข้าม 1 ใบส่งลงดรอป',
                options: opts,
                selectCount: 1,
            },
            (ans) => {
                const picked = ans.slots?.[0];
                if (!picked) return;
                const dropped = detachAttachedCommand(state, oppId, picked.slotIndex);
                if (!dropped) return;
                state.logs.push(
                    `[${playerId}] CMD_10: สไนป์ Command "${dropped.card.name}" ของ ${oppId} ลงดรอป!`
                );
                enqueueCommandDropCascade(state, oppId, picked.slotIndex, dropped);
            }
        );
    },
};

bindCascadeHooks({
    onCommandPlay,
    onCommandTrigger,
    onCommandDrop,
    onUnitCommandDropped,
    onEndTurnUnit,
});