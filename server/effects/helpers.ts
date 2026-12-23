import type {
    CardInstance,
    CardOption,
    GameState,
    PendingAnswer,
    PendingPrompt,
    SlotOption,
} from '../../shared/types';
import { runtime } from '../runtime';
import type { DistributiveOmit } from './types';

let promptSeq = 1;
const nextPromptId = () => `prompt_${promptSeq++}`;

export function setPendingPrompt(
    state: GameState,
    prompt: DistributiveOmit<PendingPrompt, 'id'>,
    onResolve: (answer: PendingAnswer) => void
) {
    const id = nextPromptId();
    state.pendingAction = { ...prompt, id } as PendingPrompt;
    runtime(state).resolvers.set(id, onResolve);
}

export function resolvePendingAction(state: GameState, playerId: string, answer: PendingAnswer) {
    const pending = state.pendingAction;
    if (!pending || pending.playerId !== playerId) return;

    const resolver = runtime(state).resolvers.get(pending.id);
    runtime(state).resolvers.delete(pending.id);
    state.pendingAction = null;

    if (resolver) resolver(answer);

    runtime(state).queue.drain(state);
}

export function shuffleArray<T>(arr: T[]): T[] {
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

export const toCardOption = (item: CardInstance): CardOption => ({
    instanceId: item.instanceId,
    name: item.card.name,
    subtitle:
        item.card.type === 'Command'
            ? `+${item.card.points ?? 1} แต้ม`
            : `${item.card.type} • Cost ${item.card.cost}`,
    text: item.card.text,
    color: item.card.color,
});

export function getSlotOptions(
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

export function discardHandById(state: GameState, playerId: string, instanceId: string) {
    const player = state.players[playerId];
    if (!player) return null;
    const idx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (idx === -1) return null;
    const [removed] = player.hand.splice(idx, 1);
    if (removed) player.discard.push(removed);
    return removed ?? null;
}

export function getOpponentId(state: GameState, playerId: string): string | undefined {
    return Object.keys(state.players).find((id) => id !== playerId);
}

export function detachAttachedCommand(
    state: GameState,
    ownerId: string,
    slotIndex: number
): CardInstance | null {
    const player = state.players[ownerId];
    const unit = player?.slots[slotIndex];
    if (!player || !unit?.attachedCommand) return null;

    const dropped = unit.attachedCommand;
    player.commandDiscard.push(dropped);
    unit.attachedCommand = null;
    return dropped;
}

export function destroyUnitAtSlot(state: GameState, ownerId: string, slotIndex: number) {
    const player = state.players[ownerId];
    const unit = player?.slots[slotIndex];
    if (!player || !unit) return null;

    player.discard.push(unit.character);
    detachAttachedCommand(state, ownerId, slotIndex);
    player.slots[slotIndex] = null;
    return unit;
}

export function swapCharactersBetweenSlots(
    state: GameState,
    playerId: string,
    slotA: number,
    slotB: number
): boolean {
    const player = state.players[playerId];
    const unitA = player?.slots[slotA];
    const unitB = player?.slots[slotB];
    if (!player || !unitA || !unitB) return false;

    [unitA.character, unitB.character] = [unitB.character, unitA.character];
    return true;
}

export function resolveDrawOneDiscardOne(state: GameState, playerId: string, tag: string) {
    drawCards(state, playerId, 1);
    const player = state.players[playerId];
    if (!player || player.hand.length === 0) return;

    state.logs.push(`[${playerId}] ✨ ${tag} ทำงาน: จั่ว 1 ใบ → รอเลือกทิ้ง 1 ใบ`);
    setPendingPrompt(
        state,
        {
            type: 'SELECT_CARD',
            playerId,
            reason: `${tag}: จั่ว 1 ทิ้ง 1 — กรุณาเลือกทิ้งการ์ดบนมือ 1 ใบ`,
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
}