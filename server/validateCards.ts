// server/validateCards.ts
import type { BaseCard } from '../shared/types';
import {
    ACTIVATABLE_COMMANDS,
    onCharacterOverwrite,
    onCharacterPlay,
    onCommandActivate,
    onCommandDrop,
    onCommandPlay,
    onCommandTrigger,
    onEndTurnUnit,
    onSkillPlay,
    onUnitCommandDropped,
    onUnitRest,
} from './effects';

export type CardIssue = {
    level: 'error' | 'warn';
    cardId?: string;
    message: string;
};

const VALID_TYPES = new Set(['Character', 'Skill', 'Command']);

function collectRegisteredIds() {
    const commandHooks = new Set<string>([
        ...Object.keys(onCommandPlay),
        ...Object.keys(onCommandTrigger),
        ...Object.keys(onCommandDrop),
        ...Object.keys(onUnitRest),
        ...Object.keys(onCommandActivate),
        ...ACTIVATABLE_COMMANDS,
    ]);

    const characterHooks = new Set<string>([
        ...Object.keys(onCharacterPlay),
        ...Object.keys(onCharacterOverwrite),
        ...Object.keys(onUnitCommandDropped),
        ...Object.keys(onEndTurnUnit),
    ]);

    const skillHooks = new Set<string>([...Object.keys(onSkillPlay)]);

    return { commandHooks, characterHooks, skillHooks };
}

export function validateCardsCatalog(cards: BaseCard[]): CardIssue[] {
    const issues: CardIssue[] = [];
    const seenIds = new Set<string>();
    const catalogIds = new Set<string>();

    for (const card of cards) {
        if (!card || typeof card !== 'object') {
            issues.push({ level: 'error', message: 'พบรายการการ์ดที่ไม่ใช่อ็อบเจ็กต์' });
            continue;
        }

        if (!card.id || typeof card.id !== 'string') {
            issues.push({ level: 'error', message: 'การ์ดขาดฟิลด์ id ที่ถูกต้อง' });
            continue;
        }

        if (seenIds.has(card.id)) {
            issues.push({ level: 'error', cardId: card.id, message: `ID ซ้ำกัน: ${card.id}` });
        }
        seenIds.add(card.id);
        catalogIds.add(card.id);

        if (!card.name || typeof card.name !== 'string') {
            issues.push({ level: 'error', cardId: card.id, message: 'ขาดชื่อการ์ด (name)' });
        }

        if (!VALID_TYPES.has(card.type)) {
            issues.push({
                level: 'error',
                cardId: card.id,
                message: `type ไม่ถูกต้อง: ${String(card.type)}`,
            });
        }

        if (card.cost !== undefined && (typeof card.cost !== 'number' || Number.isNaN(card.cost) || card.cost < 0)) {
            issues.push({ level: 'error', cardId: card.id, message: 'cost ต้องเป็นตัวเลข >= 0' });
        }

        if (card.points !== undefined && (typeof card.points !== 'number' || Number.isNaN(card.points))) {
            issues.push({ level: 'error', cardId: card.id, message: 'points ต้องเป็นตัวเลข' });
        }

        if (card.type === 'Command' && card.isTrigger && card.points === undefined) {
            issues.push({
                level: 'warn',
                cardId: card.id,
                message: 'เป็น Trigger Command แต่ไม่ได้ระบุ points (จะ fallback เป็น 5)',
            });
        }

        if (card.attackElements !== undefined && !Array.isArray(card.attackElements)) {
            issues.push({ level: 'error', cardId: card.id, message: 'attackElements ต้องเป็น array' });
        }

        if (card.weaknesses !== undefined && !Array.isArray(card.weaknesses)) {
            issues.push({ level: 'error', cardId: card.id, message: 'weaknesses ต้องเป็น array' });
        }
    }

    // ตรวจ hook ที่ผูกไว้ใน effects/ แต่ไม่พบ ID ใน cards.json (กันพิมพ์ ID ผิดหรือลืมลบ)
    const { commandHooks, characterHooks, skillHooks } = collectRegisteredIds();

    for (const id of commandHooks) {
        if (!catalogIds.has(id)) {
            issues.push({
                level: 'warn',
                cardId: id,
                message: `ลงทะเบียน Command hook ไว้ใน effects/ แต่ไม่มี ${id} ใน cards.json`,
            });
        }
    }

    for (const id of characterHooks) {
        if (!catalogIds.has(id)) {
            issues.push({
                level: 'warn',
                cardId: id,
                message: `ลงทะเบียน Character hook ไว้ใน effects/ แต่ไม่มี ${id} ใน cards.json`,
            });
        }
    }

    for (const id of skillHooks) {
        if (!catalogIds.has(id)) {
            issues.push({
                level: 'warn',
                cardId: id,
                message: `ลงทะเบียน Skill hook ไว้ใน effects/ แต่ไม่มี ${id} ใน cards.json`,
            });
        }
    }

    // ตรวจว่า Command ที่อยู่ใน ACTIVATABLE_COMMANDS มี handler ใน onCommandActivate ครบไหม
    for (const id of ACTIVATABLE_COMMANDS) {
        if (!onCommandActivate[id]) {
            issues.push({
                level: 'error',
                cardId: id,
                message: `อยู่ใน ACTIVATABLE_COMMANDS แต่ไม่มี handler ใน onCommandActivate`,
            });
        }
    }

    return issues;
}