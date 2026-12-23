// server/engine.ts
import type {
    BaseCard,
    CardInstance,
    GameState,
    PendingAnswer,
    PlayerState,
    UnitOnField,
    PendingPrompt
} from '../shared/types';
import {
    enqueueEndTurnUnitEffects,
    onCharacterOverwrite,
    onCharacterPlay,
    onCommandActivate,
    onCommandPlay,
    onCommandTrigger,
    onSkillPlay,
    onUnitRest,
    resolvePendingAction as resolveEffectPendingAction,
    resolveAttackWithReactions,
} from './effects';

import { runtime } from './runtime';

interface PendingCostJob {
    playerId: string;
    instanceId: string;
    slotIndex?: number;
    cost: number;
}

let uidCounter = 1;
const nextId = (prefix: string) => `${prefix}_${uidCounter++}`;

function shuffle<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
}

function buildMockDeck(pool: BaseCard[], targetCount: number): CardInstance[] {
    const deck: CardInstance[] = [];
    for (let i = 0; i < targetCount; i++) {
        const base = pool[i % pool.length]!;
        deck.push({ instanceId: nextId('card'), card: base });
    }
    return deck;
}

function createPlayer(id: string, allCards: BaseCard[]): PlayerState {
    const charPool = allCards.filter((c) => c.type === 'Character');
    const skillPool = allCards.filter((c) => c.type === 'Skill');
    const cmdPool = allCards.filter((c) => c.type === 'Command');

    const mainPool = [...charPool, ...skillPool];
    const mainDeck = shuffle(buildMockDeck(mainPool.length ? mainPool : allCards, 30));
    const commandDeck = shuffle(buildMockDeck(cmdPool.length ? cmdPool : allCards, 20));

    return {
        id,
        score: 0,
        targetScore: 30,
        maxHandSize: 7,
        turnCount: id === 'P1' ? 1 : 0,
        mainDeck,
        commandDeck,
        hand: [],
        slots: [null, null, null],
        discard: [],
        commandDiscard: [],
    };
}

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

export function drawCard(state: GameState, playerId: string, count = 1) {
    const player = state.players[playerId];
    if (!player) return;

    for (let i = 0; i < count; i++) {
        if (player.mainDeck.length === 0) {
            if (player.discard.length === 0) {
                state.logs.push(`[${playerId}] Main Deck และสุสานว่างเปล่า จั่วไม่ได้`);
                return;
            }
            player.mainDeck = shuffle(player.discard);
            player.discard = [];
            state.logs.push(`[${playerId}] ♻️ Main Deck หมด! สับสุสานกลับเป็นกองใหม่`);
        }
        const card = player.mainDeck.pop();
        if (card) player.hand.push(card);
    }
}

export function startMulligan(state: GameState, _handSize = 4) {
    state.mulliganDone = { P1: false, P2: false };
    state.phase = 'MULLIGAN' as any;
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

function popTopCommand(state: GameState, player: PlayerState): CardInstance | null {
    if (player.commandDeck.length === 0) {
        if (player.commandDiscard.length === 0) {
            state.logs.push(`[${player.id}] Command Deck และสุสาน Command ว่างเปล่า`);
            return null;
        }
        player.commandDeck = shuffle(player.commandDiscard);
        player.commandDiscard = [];
        state.logs.push(`[${player.id}] ♻️ Command Deck หมด! สับสุสาน Command กลับเป็นกองใหม่`);
    }
    return player.commandDeck.pop() ?? null;
}

function resolveTriggeredCommand(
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

    const handledCustom = onCommandTrigger[cmd.card.id]?.({
        state,
        playerId: player.id,
        slotIndex,
        card: cmd,
        popTopCommand: () => popTopCommand(state, player),
        endTurn: () => {
            if (!checkWinner(state, player)) switchTurn(state, player.id);
        },
    });

    if (handledCustom) {
        return true;
    }

    state.logs.push(
        `[${player.id}] ⚡ TRIGGER! "${cmd.card.name}" ได้ +${trigPoints} แต้มทันที (รวม ${player.score}/${player.targetScore}) → หลุดลง Command Drop และตัดจบเทิร์น!`
    );
    if (!checkWinner(state, player)) switchTurn(state, player.id);
    return true;
}

function validateCharacterSlot(
    state: GameState,
    player: PlayerState,
    slotIndex?: number
): { ok: true; targetSlot: number; existingUnit: UnitOnField | null } | { ok: false } {
    const maxAllowedUnits = Math.min(3, Math.max(1, player.turnCount));
    const currentCount = player.slots.filter((s) => s !== null).length;
    const targetSlot =
        slotIndex !== undefined ? slotIndex : player.slots.findIndex((s) => s === null);

    if (targetSlot === -1) {
        state.logs.push(`[${player.id}] สนามเต็ม 3 ช่องแล้ว! กรุณาเลือกช่องเพื่อลงทับ`);
        return { ok: false };
    }

    const existingUnit = player.slots[targetSlot] ?? null;
    if (!existingUnit && currentCount >= maxAllowedUnits) {
        state.logs.push(
            `[${player.id}] เทิร์นที่ ${player.turnCount} ลงได้สูงสุด ${maxAllowedUnits} ตัวเท่านั้น`
        );
        return { ok: false };
    }

    if (existingUnit) {
        if (existingUnit.isRest) {
            state.logs.push(
                `[${player.id}] ลงทับได้เฉพาะตัวที่ Stand อยู่เท่านั้น (ช่อง ${targetSlot + 1} ติด Rest)`
            );
            return { ok: false };
        }
        if (existingUnit.overwrittenThisTurn) {
            state.logs.push(`[${player.id}] ช่อง ${targetSlot + 1} ลงทับไปแล้วในเทิร์นนี้`);
            return { ok: false };
        }
        if (existingUnit.summonedTurn === state.turnNumber) {
            state.logs.push(
                `[${player.id}] ห้ามลงทับตัวที่เพิ่งลงในเทิร์นเดียวกัน (ช่อง ${targetSlot + 1})`
            );
            return { ok: false };
        }
    }

    return { ok: true, targetSlot, existingUnit };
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
            player.discard.push(existingUnit.character);
            if (existingUnit.attachedCommand) {
                player.commandDiscard.push(existingUnit.attachedCommand);
            }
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

    // Skill -> ทำงานผ่าน Hook โดยตรง (ไม่ต้องค้างใน Action Stack)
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

    const idx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (idx === -1) return;
    const targetCard = player.hand[idx]!;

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

function isValidAnswer(p: PendingPrompt, a: PendingAnswer): boolean {
  if (a.skip) return p.type !== 'INFO_VIEW' && p.optional === true;
  if (p.type === 'INFO_VIEW') return true;

  if (p.type === 'SELECT_CARD') {
    const ids = a.cardInstanceIds;
    if (!Array.isArray(ids) || new Set(ids).size !== ids.length) return false;
    if (ids.length < p.minSelect || ids.length > p.maxSelect) return false;
    return ids.every(id => p.options.some(o => o.instanceId === id));
  }

  const slots = a.slots;
  if (!Array.isArray(slots) || slots.length !== p.selectCount) return false;
  const keys = slots.map(s => `${s?.ownerId}:${s?.slotIndex}`);
  const allowed = new Set(p.options.map(o => `${o.ownerId}:${o.slotIndex}`));
  return new Set(keys).size === keys.length && keys.every(k => allowed.has(k));
}

export function resolvePendingAction(
    state: GameState,
    playerId: string,
    answer: PendingAnswer
) {
    const pending = state.pendingAction;
    if (!pending || pending.playerId !== playerId) return;

    if (!isValidAnswer(pending, answer)) return;

    const job = runtime(state).costJobs.get(pending.id);
    if (!job) {
        resolveEffectPendingAction(state, playerId, answer);
        return;
    }

    runtime(state).costJobs.delete(pending.id);
    state.pendingAction = null;

    if (answer.skip) {
        state.logs.push(`[${playerId}] ยกเลิกการจ่าย Cost`);
        return;
    }

    const player = state.players[playerId];
    const selectedIds = Array.from(new Set(answer.cardInstanceIds ?? [])).filter(
        (id) => id !== job.instanceId
    );
    if (!player || selectedIds.length !== job.cost) {
        state.logs.push(`[${playerId}] จำนวนการ์ดที่เลือกทิ้งไม่ตรงกับ Cost (${job.cost} ใบ)`);
        return;
    }

    const discardedNames: string[] = [];
    for (const id of selectedIds) {
        const handIdx = player.hand.findIndex((c) => c.instanceId === id);
        if (handIdx !== -1) {
            const [removed] = player.hand.splice(handIdx, 1);
            if (removed) {
                player.discard.push(removed);
                discardedNames.push(removed.card.name);
            }
        }
    }

    if (discardedNames.length < job.cost) {
        state.logs.push(`[${playerId}] การ์ดที่เลือกไม่ถูกต้อง ยกเลิกการลง`);
        return;
    }

    state.logs.push(`[${playerId}] จ่าย Cost ทิ้งมือ ${discardedNames.join(', ')}`);
    executePlayCard(state, playerId, job.instanceId, job.slotIndex);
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
        onUnitRest[unit.attachedCommand.card.id]?.({
            state,
            playerId,
            slotIndex,
            card: unit.attachedCommand,
            popTopCommand: () => popTopCommand(state, player),
            endTurn: () => {
                if (!checkWinner(state, player)) switchTurn(state, playerId);
            },
            resolveTrigger: (targetSlot, revealedCmd) => {
                const targetUnit = player.slots[targetSlot];
                if (!targetUnit) return false;
                return resolveTriggeredCommand(state, player, targetUnit, targetSlot, revealedCmd);
            },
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

    const discardIdx = player.hand.findIndex((c) => c.instanceId === discardInstanceId);
    if (discardIdx === -1) return;

    const [discarded] = player.hand.splice(discardIdx, 1);
    if (discarded) player.discard.push(discarded);
    if (unit.attachedCommand) player.commandDiscard.push(unit.attachedCommand);

    const newCmd = popTopCommand(state, player);
    unit.attachedCommand = newCmd;
    unit.isRest = true;
    unit.usedCmdThisTurn = false;

    state.logs.push(
        `[${playerId}] ทิ้ง "${discarded?.card.name}" + Rest ช่อง ${slotIndex + 1} เพื่อเปลี่ยน Command` +
            (newCmd ? ` → ได้ "${newCmd.card.name}" (${newCmd.card.points ?? 1} แต้ม)` : '')
    );

    if (newCmd?.card.isTrigger) {
        resolveTriggeredCommand(state, player, unit, slotIndex, newCmd);
        return;
    }

    if (newCmd) onCommandPlay[newCmd.card.id]?.({ state, playerId, slotIndex, card: newCmd });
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
    handler({
        state,
        playerId,
        slotIndex,
        card: cmd,
        popTopCommand: () => popTopCommand(state, player),
        endTurn: () => {
            if (!checkWinner(state, player)) switchTurn(state, playerId);
        },
        resolveTrigger: (targetSlot, revealedCmd) => {
            const targetUnit = player.slots[targetSlot];
            if (!targetUnit) return false;
            return resolveTriggeredCommand(state, player, targetUnit, targetSlot, revealedCmd);
        },
    });
}

export function discardUnit(state: GameState, playerId: string, slotIndex: number) {
    const player = state.players[playerId];
    const unit = player?.slots[slotIndex];
    if (!player || !unit) return;
    player.discard.push(unit.character);
    if (unit.attachedCommand) player.commandDiscard.push(unit.attachedCommand);
    player.slots[slotIndex] = null;
    state.logs.push(`[${playerId}] ทิ้ง Character ช่อง ${slotIndex + 1} "${unit.character.card.name}"`);
}

export function discardFromHand(state: GameState, playerId: string, instanceId: string) {
    const player = state.players[playerId];
    if (!player) return;
    const idx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (idx === -1) return;
    const [removed] = player.hand.splice(idx, 1);
    if (removed) {
        player.discard.push(removed);
        state.logs.push(`[${playerId}] ทิ้งการ์ดจากมือ: ${removed.card.name}`);
    }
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
    player.slots.forEach((unit) => {
        if (!unit) return;
        if (!unit.isRest && unit.attachedCommand) gained += unit.attachedCommand.card.points ?? 1;
    });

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

function checkWinner(state: GameState, player: PlayerState): boolean {
    if (player.score >= player.targetScore) {
        state.winnerId = player.id;
        state.logs.push(`🏆 ${player.id} ชนะเกมแล้ว! (คะแนน ${player.score}/${player.targetScore})`);
        return true;
    }
    return false;
}

function switchTurn(state: GameState, currentPlayerId: string) {
    const nextPlayerId = currentPlayerId === 'P1' ? 'P2' : 'P1';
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