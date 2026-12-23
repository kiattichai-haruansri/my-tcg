// server/effects.ts
import type {
    CardInstance,
    CardOption,
    GameState,
    PendingAnswer,
    PendingPrompt,
    SlotOption,
} from '../shared/types';

import { effectQueue } from './effectQueue';

export type EffectContext = {
    state: GameState;
    playerId: string;
    slotIndex?: number;
    card?: CardInstance;
    popTopCommand?: () => CardInstance | null;
    endTurn?: () => void;
    resolveTrigger?: (slotIndex: number, cmd: CardInstance) => boolean;
};

// เก็บ callback ที่รอคำตอบจากผู้เล่น (ไม่ถูกส่งไปฝั่ง Client)
const pendingResolvers = new Map<string, (answer: PendingAnswer) => void>();

let promptSeq = 1;
const nextPromptId = () => `prompt_${promptSeq++}`;

export function clearPendingResolvers() {
    pendingResolvers.clear();
    effectQueue.clear();
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export function setPendingPrompt(
    state: GameState,
    prompt: DistributiveOmit<PendingPrompt, 'id'>,
    onResolve: (answer: PendingAnswer) => void
) {
    const id = nextPromptId();
    state.pendingAction = { ...prompt, id } as PendingPrompt;
    pendingResolvers.set(id, onResolve);
}

export function resolvePendingAction(state: GameState, playerId: string, answer: PendingAnswer) {
    const pending = state.pendingAction;
    if (!pending || pending.playerId !== playerId) return;

    const resolver = pendingResolvers.get(pending.id);
    pendingResolvers.delete(pending.id);
    state.pendingAction = null;

    if (resolver) resolver(answer);

    effectQueue.drain(state);
}

// ---------- Helpers ----------
function shuffleArray<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
}

export function drawCards(state: GameState, playerId: string, count: number) {
    const player = state.players[playerId];
    if (!player) return;

    for (let i = 0; i < count; i++) {
        if (player.mainDeck.length === 0) {
            if (player.discard.length === 0) {
                state.logs.push(`[${playerId}] กองหลักและสุสานว่างหมด จั่วเพิ่มไม่ได้`);
                break;
            }
            player.mainDeck = shuffleArray(player.discard);
            player.discard = [];
            state.logs.push(`[${playerId}] 🔄 รีกอง Main Deck จากสุสาน`);
        }
        const drawn = player.mainDeck.pop();
        if (drawn) player.hand.push(drawn);
    }
}

const toCardOption = (item: CardInstance): CardOption => ({
    instanceId: item.instanceId,
    name: item.card.name,
    subtitle:
        item.card.type === 'Command'
            ? `+${item.card.points ?? 1} แต้ม`
            : `${item.card.type} • Cost ${item.card.cost}`,
    text: item.card.text,
    color: item.card.color,
});

function enqueueCommandDropCascade(
    state: GameState,
    ownerId: string,
    slotIndex: number,
    droppedCmd: CardInstance,
    onEndTurn?: () => void
) {
    const owner = state.players[ownerId];
    if (!owner) return;

    const unitAtEnqueue = owner.slots[slotIndex];
    const expectedCharId = unitAtEnqueue?.character.card.id;

    const onDrop = onCommandDrop[droppedCmd.card.id];
    if (onDrop) {
        effectQueue.enqueue(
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
        const onUnitDrop = onUnitCommandDropped[expectedCharId];
        if (onUnitDrop) {
            effectQueue.enqueue(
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
    if (!player) return;

    player.slots.forEach((unit, slotIndex) => {
        if (!unit) return;
        const hook = onEndTurnUnit[unit.character.card.id];
        if (!hook) return;

        effectQueue.enqueue(state, {
            sourceKind: 'END_TURN',
            controllerId: playerId,
            originOwnerId: playerId,
            slotIndex,
            run: () => hook({ state, playerId, slotIndex, card: unit.attachedCommand ?? undefined }),
        });
    });
}

function getSlotOptions(
    state: GameState,
    filter: (ownerId: string, slotIndex: number) => boolean,
    mode: 'CHAR' | 'CMD' = 'CHAR'
): SlotOption[] {
    const opts: SlotOption[] = [];
    for (const ownerId of Object.keys(state.players)) {
        const player = state.players[ownerId]!;
        player.slots.forEach((unit, slotIndex) => {
            if (!unit || !filter(ownerId, slotIndex)) return;
            opts.push({
                ownerId,
                slotIndex,
                label:
                    mode === 'CMD'
                        ? (unit.attachedCommand?.card.name ?? 'ไม่มี Command')
                        : unit.character.card.name,
                sublabel:
                    mode === 'CMD'
                        ? `${ownerId} Slot ${slotIndex + 1} (+${unit.attachedCommand?.card.points ?? 0})`
                        : `${ownerId} Slot ${slotIndex + 1} • Cmd: ${unit.attachedCommand?.card.name ?? 'ไม่มี'}`,
            });
        });
    }
    return opts;
}

function discardHandById(state: GameState, playerId: string, instanceId: string) {
    const player = state.players[playerId];
    if (!player) return null;
    const idx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (idx === -1) return null;
    const [removed] = player.hand.splice(idx, 1);
    if (removed) player.discard.push(removed);
    return removed ?? null;
}

function clearOpponentCommandsAndEndTurn({ state, playerId, card, endTurn }: EffectContext): boolean {
    const oppId = Object.keys(state.players).find((id) => id !== playerId);
    const opp = oppId ? state.players[oppId] : undefined;
    if (!oppId || !opp) return false;

    const droppedCommands: { slotIndex: number; cmd: CardInstance; charId?: string }[] = [];
    opp.slots.forEach((unit, slotIndex) => {
        if (!unit?.attachedCommand) return;
        const cmd = unit.attachedCommand;
        opp.commandDiscard.push(cmd);
        unit.attachedCommand = null;
        droppedCommands.push({ slotIndex, cmd, charId: unit.character.card.id });
    });

    const label = card ? `${card.card.id} (${card.card.name})` : 'Trigger ล้าง Command';
    state.logs.push(
        `[${playerId}] 💥 ${label} ทำงาน: ถอด Command ของ ${oppId} ${droppedCommands.length} ใบลงดรอป และบังคับจบเทิร์น`
    );

    const finishTurn = () => {
        if (endTurn) endTurn();
        else state.phase = 'END';
    };

    effectQueue.requestEndTurn(finishTurn);

    for (const { slotIndex, cmd } of droppedCommands) {
        enqueueCommandDropCascade(state, oppId, slotIndex, cmd, finishTurn);
    }

    effectQueue.drain(state, finishTurn);
    return true;
}

function applyRevealedCommand(
    ctx: EffectContext,
    slotIndex: number,
    newCmd: CardInstance | null
) {
    if (!newCmd) return;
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
        const handled = onCommandTrigger[newCmd.card.id]?.({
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

    onCommandPlay[newCmd.card.id]?.({
        state,
        playerId,
        slotIndex,
        card: newCmd,
        popTopCommand,
        endTurn,
        resolveTrigger,
    });
}

// ---------- รายชื่อ Command ที่กดใช้ได้ใน MAIN Phase ----------
export const ACTIVATABLE_COMMANDS = new Set(['CMD_08', 'CMD_09', 'CMD_10']);

// ---------- Registry แยกตามจังหวะ (Event Hooks) ----------

// 1. เมื่อ Command ถูกเปิดมาแปะบนสนาม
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

// 1b. เมื่อ Trigger Command ทำงาน (คืน true ถ้าบังคับจบเทิร์นแล้ว)
export const onCommandTrigger: Record<string, (ctx: EffectContext) => boolean | void> = {
    CMD_TRIG_02: (ctx) => clearOpponentCommandsAndEndTurn(ctx),
};

// 2. เมื่อ Command ถูกส่งลงดรอป
export const onCommandDrop: Record<string, (ctx: EffectContext) => void> = {
    CMD_07: ({ state, playerId, slotIndex }) => {
        if (slotIndex === undefined) return;
        const player = state.players[playerId];
        const unit = player?.slots[slotIndex];
        if (!player || !unit) return;

        player.discard.push(unit.character);
        if (unit.attachedCommand) {
            player.commandDiscard.push(unit.attachedCommand);
            unit.attachedCommand = null;
        }
        player.slots[slotIndex] = null;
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
                if (idx !== -1 && unit) {
                    if (unit.attachedCommand) {
                        player.commandDiscard.push(unit.attachedCommand);
                        unit.attachedCommand = null;
                    }
                    const [salvaged] = player.commandDiscard.splice(idx, 1);
                    if (salvaged) {
                        unit.attachedCommand = salvaged;
                        state.logs.push(
                            `[${playerId}] กู้ Command "${salvaged.card.name}" มาติดที่ช่อง ${slotIndex + 1}`
                        );
                    }
                }
            }
        );
    },
};

// 3. เมื่อ Command ของยูนิตนี้ถูกส่งลงดรอป (เช่น CHAR_04)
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

                if (unit.attachedCommand) {
                    player.commandDiscard.push(unit.attachedCommand);
                    unit.attachedCommand = null;
                }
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

// 4. เมื่อยูนิตเข้าสู่สถานะ Rest (เช่น CMD_03)
export const onUnitRest: Record<string, (ctx: EffectContext) => void> = {
    CMD_03: (ctx) => {
        const { state, playerId, slotIndex, popTopCommand } = ctx;
        if (slotIndex === undefined || !popTopCommand) return;
        const player = state.players[playerId];
        const unit = player?.slots[slotIndex];
        if (!player || !unit || !unit.attachedCommand) return;

        const oldCmd = unit.attachedCommand;
        player.commandDiscard.push(oldCmd);
        const newCmd = popTopCommand();
        unit.attachedCommand = newCmd;

        state.logs.push(
            `[${playerId}] ✨ CMD_03 ทำงาน: ติด Rest → ส่ง "${oldCmd.card.name}" ลงดรอป` +
            (newCmd ? ` และเปิด "${newCmd.card.name}" (${newCmd.card.points ?? 1} แต้ม) มาแทน` : '')
        );
        applyRevealedCommand(ctx, slotIndex, newCmd);
    },
};

// 5. เมื่อ Character ถูกลงทับ
export const onCharacterOverwrite: Record<string, (ctx: EffectContext) => void> = {
    CHAR_07: ({ state, playerId }) => {
        drawCards(state, playerId, 1);
        state.logs.push(`[${playerId}] ✨ CHAR_07 ทำงาน: ถูกลงทับ → จั่วการ์ด 1 ใบ`);
    },
};

// 6. เมื่อ Character ลงสนาม
export const onCharacterPlay: Record<string, (ctx: EffectContext) => void> = {
    CHAR_03: ({ state, playerId }) => {
        drawCards(state, playerId, 1);
        const player = state.players[playerId];
        if (!player || player.hand.length === 0) return;

        state.logs.push(`[${playerId}] ✨ CHAR_03 ทำงาน: จั่ว 1 ใบ → รอเลือกทิ้ง 1 ใบ`);
        setPendingPrompt(
            state,
            {
                type: 'SELECT_CARD',
                playerId,
                reason: 'CHAR_03: จั่ว 1 ทิ้ง 1 — กรุณาเลือกทิ้งการ์ดบนมือ 1 ใบ',
                options: player.hand.map(toCardOption),
                minSelect: 1,
                maxSelect: 1,
            },
            (ans) => {
                const discarded = ans.cardInstanceIds?.[0]
                    ? discardHandById(state, playerId, ans.cardInstanceIds[0])
                    : null;
                if (discarded) state.logs.push(`[${playerId}] ทิ้งการ์ด: "${discarded.card.name}"`);
            }
        );
    },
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
                const player = state.players[playerId]!;
                const uA = player.slots[a.slotIndex];
                const uB = player.slots[b.slotIndex];
                if (!uA || !uB) return;
                [uA.character, uB.character] = [uB.character, uA.character];
                state.logs.push(
                    `[${playerId}] 🔄 สลับตำแหน่งช่อง ${a.slotIndex + 1} ↔ ช่อง ${b.slotIndex + 1} (Command ไม่ตาม)`
                );
            }
        );
    },
};

// 7. เมื่อจบเทิร์นของเรา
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

// 8. เมื่อร่ายการ์ด Skill จากบนมือ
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
                const player = state.players[picked.ownerId]!;
                const unit = player.slots[picked.slotIndex];
                if (!unit) return;
                player.discard.push(unit.character);
                if (unit.attachedCommand) player.commandDiscard.push(unit.attachedCommand);
                player.slots[picked.slotIndex] = null;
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
                        const tPlayer = state.players[target.ownerId]!;
                        const tUnit = tPlayer.slots[target.slotIndex];
                        if (!tUnit?.attachedCommand) return;
                        const dropped = tUnit.attachedCommand;
                        tPlayer.commandDiscard.push(dropped);
                        tUnit.attachedCommand = null;
                        state.logs.push(
                            `[${playerId}] SKL_01: สไนป์ Command "${dropped.card.name}" ของ ${target.ownerId} ลงดรอป!`
                        );
                        enqueueCommandDropCascade(state, target.ownerId, target.slotIndex, dropped);
                    }
                );
            }
        );
    },
    SKL_02: ({ state, playerId }) => {
        drawCards(state, playerId, 1);
        const player = state.players[playerId];
        if (!player || player.hand.length === 0) return;

        state.logs.push(`[${playerId}] ✨ SKL_02 ทำงาน: จั่ว 1 ใบ → รอเลือกทิ้ง 1 ใบ`);
        setPendingPrompt(
            state,
            {
                type: 'SELECT_CARD',
                playerId,
                reason: 'SKL_02: จั่ว 1 ทิ้ง 1 — กรุณาเลือกทิ้งการ์ดบนมือ 1 ใบ',
                options: player.hand.map(toCardOption),
                minSelect: 1,
                maxSelect: 1,
            },
            (ans) => {
                const discarded = ans.cardInstanceIds?.[0]
                    ? discardHandById(state, playerId, ans.cardInstanceIds[0])
                    : null;
                if (discarded) state.logs.push(`[${playerId}] ทิ้งการ์ด: "${discarded.card.name}"`);
            }
        );
    },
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
                const player = state.players[playerId]!;
                const uA = player.slots[a.slotIndex];
                const uB = player.slots[b.slotIndex];
                if (!uA || !uB) return;
                [uA.character, uB.character] = [uB.character, uA.character];
                state.logs.push(
                    `[${playerId}] 🔄 สลับตำแหน่งช่อง ${a.slotIndex + 1} ↔ ช่อง ${b.slotIndex + 1} (Command ไม่ตาม)`
                );
            }
        );
    },
    SKL_04: ({ state, playerId }) => {
        const oppId = playerId === 'P1' ? 'P2' : 'P1';
        const opp = state.players[oppId];
        if (!opp) return;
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
};

// 9. เมื่อผู้เล่นกดสั่งใช้ Command บนสนาม "เทิร์นละครั้ง" (ACTIVATE)
export const onCommandActivate: Record<string, (ctx: EffectContext) => void> = {
    CMD_08: ({ state, playerId }) => {
        const player = state.players[playerId];
        if (!player) return;
        const topCard = player.commandDeck[player.commandDeck.length - 1];
        if (!topCard) {
            state.logs.push(`[${playerId}] CMD_08: กอง Command ว่างเปล่า ไม่มีให้ดู`);
            return;
        }
        state.logs.push(`[${playerId}] ✨ CMD_08 ทำงาน: แอบดูท็อปกอง Command (${topCard.card.name})`);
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
                const player = state.players[playerId]!;
                const unit = player.slots[picked.slotIndex];
                if (!unit?.attachedCommand) return;
                const oldCmd = unit.attachedCommand;
                player.commandDiscard.push(oldCmd);
                const newCmd = popTopCommand();
                unit.attachedCommand = newCmd;
                state.logs.push(
                    `[${playerId}] CMD_09: ส่ง "${oldCmd.card.name}" ลงดรอป` +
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

        const oppId = playerId === 'P1' ? 'P2' : 'P1';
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
                const oppPlayer = state.players[oppId]!;
                const tUnit = oppPlayer.slots[picked.slotIndex];
                if (!tUnit?.attachedCommand) return;
                const dropped = tUnit.attachedCommand;
                oppPlayer.commandDiscard.push(dropped);
                tUnit.attachedCommand = null;
                state.logs.push(
                    `[${playerId}] CMD_10: สไนป์ Command "${dropped.card.name}" ของ ${oppId} ลงดรอป!`
                );
                enqueueCommandDropCascade(state, oppId, picked.slotIndex, dropped);
            }
        );
    },
};

// 10. ระบบต่อสู้ + Reaction Window (เฟส 4: CHAR_06, CMD_11, CMD_12)
export function resolveAttackWithReactions(
    state: GameState,
    attackerPlayerId: string,
    attackerSlotIndex: number,
    popTopCommandFor: (pid: string) => CardInstance | null
) {
    const defenderPlayerId = attackerPlayerId === 'P1' ? 'P2' : 'P1';
    const attackerPlayer = state.players[attackerPlayerId];
    const defenderPlayer = state.players[defenderPlayerId];
    if (!attackerPlayer || !defenderPlayer) return;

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
                let cmdMsg = '';
                let droppedCmd: CardInstance | null = null;
                if (defender.attachedCommand) {
                    droppedCmd = defender.attachedCommand;
                    defenderPlayer.commandDiscard.push(droppedCmd);
                    cmdMsg = ` + Command "${droppedCmd.card.name}" หลุดลงดรอป!`;
                    defender.attachedCommand = null;
                }
                state.logs.push(
                    `[${attackerPlayerId}] ⚔️ ช่อง ${targetSlotIndex + 1}: "${attacker.character.card.name}" ตี "${defender.character.card.name}" ด้วยธาตุ [${matchedElements.join(', ')}] → แพ้ทาง! เป้าหมายติด Rest${cmdMsg}`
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
            setPendingPrompt(
                state,
                {
                    type: 'SELECT_CARD',
                    playerId: defenderPlayerId,
                    reason: `CMD_12 (1/2): ทิ้งการ์ดใบที่ 1/2 เพื่อ Stand และกันเสีย Command (หรือกดข้าม)`,
                    options: defenderPlayer.hand.map(toCardOption),
                    minSelect: 1,
                    maxSelect: 1,
                    optional: true,
                },
                (ans1) => {
                    if (ans1.skip || !ans1.cardInstanceIds?.[0]) {
                        finalizeHit(false);
                        return;
                    }
                    discardHandById(state, defenderPlayerId, ans1.cardInstanceIds[0]);
                    setPendingPrompt(
                        state,
                        {
                            type: 'SELECT_CARD',
                            playerId: defenderPlayerId,
                            reason: `CMD_12 (2/2): เลือกทิ้งการ์ดใบที่ 2/2 เพื่อยืน Stand`,
                            options: defenderPlayer.hand.map(toCardOption),
                            minSelect: 1,
                            maxSelect: 1,
                        },
                        (ans2) => {
                            if (ans2.cardInstanceIds?.[0]) {
                                discardHandById(state, defenderPlayerId, ans2.cardInstanceIds[0]);
                            }
                            finalizeHit(true);
                        }
                    );
                }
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
        setPendingPrompt(
            state,
            {
                type: 'SELECT_CARD',
                playerId: defenderPlayerId,
                reason: `CHAR_06 (Bodyguard): ทิ้งมือใบที่ 1/2 เพื่อย้ายเป้าโจมตีไปที่ช่อง ${bodyguardSlot + 1} (หรือกดข้าม)`,
                options: defenderPlayer.hand.map(toCardOption),
                minSelect: 1,
                maxSelect: 1,
                optional: true,
            },
            (ans1) => {
                if (ans1.skip || !ans1.cardInstanceIds?.[0]) {
                    executeHit(attackerSlotIndex);
                    return;
                }
                discardHandById(state, defenderPlayerId, ans1.cardInstanceIds[0]);
                setPendingPrompt(
                    state,
                    {
                        type: 'SELECT_CARD',
                        playerId: defenderPlayerId,
                        reason: `CHAR_06 (Bodyguard): ทิ้งมือใบที่ 2/2 เพื่อยืนยันย้ายเป้า`,
                        options: defenderPlayer.hand.map(toCardOption),
                        minSelect: 1,
                        maxSelect: 1,
                    },
                    (ans2) => {
                        if (ans2.cardInstanceIds?.[0]) {
                            discardHandById(state, defenderPlayerId, ans2.cardInstanceIds[0]);
                        }
                        state.logs.push(
                            `[${defenderPlayerId}] 🛡️ CHAR_06 ทำงาน: ย้ายเป้าการโจมตีไปที่ช่อง ${bodyguardSlot + 1}!`
                        );
                        executeHit(bodyguardSlot);
                    }
                );
            }
        );
        return;
    }

    executeHit(attackerSlotIndex);
}