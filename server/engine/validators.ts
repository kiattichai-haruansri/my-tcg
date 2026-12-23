import type { GameState, PendingAnswer, PendingPrompt, PlayerState, UnitOnField } from '../../shared/types';

export function validateCharacterSlot(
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

export function isValidAnswer(p: PendingPrompt, a: PendingAnswer): boolean {
    if (a.skip) return p.type !== 'INFO_VIEW' && p.optional === true;
    if (p.type === 'INFO_VIEW') return true;

    if (p.type === 'SELECT_CARD') {
        const ids = a.cardInstanceIds;
        if (!Array.isArray(ids) || new Set(ids).size !== ids.length) return false;
        if (ids.length < p.minSelect || ids.length > p.maxSelect) return false;
        return ids.every((id) => p.options.some((o) => o.instanceId === id));
    }

    const slots = a.slots;
    if (!Array.isArray(slots) || slots.length !== p.selectCount) return false;
    const keys = slots.map((s) => `${s?.ownerId}:${s?.slotIndex}`);
    const allowed = new Set(p.options.map((o) => `${o.ownerId}:${o.slotIndex}`));
    return new Set(keys).size === keys.length && keys.every((k) => allowed.has(k));
}