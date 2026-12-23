import type { BaseCard, CardInstance, GameState, PlayerState, UnitOnField } from '../../shared/types';

let uidCounter = 1;
export const nextId = (prefix: string) => `${prefix}_${uidCounter++}`;

export function shuffle<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
}

export function buildMockDeck(pool: BaseCard[], targetCount: number): CardInstance[] {
    const deck: CardInstance[] = [];
    for (let i = 0; i < targetCount; i++) {
        const base = pool[i % pool.length]!;
        deck.push({ instanceId: nextId('card'), card: base });
    }
    return deck;
}

export function createPlayer(id: string, allCards: BaseCard[]): PlayerState {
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

export function getOpponentId(currentPlayerId: string): 'P1' | 'P2' {
    return currentPlayerId === 'P1' ? 'P2' : 'P1';
}

export function removeHandCardById(player: PlayerState, instanceId: string): CardInstance | null {
    const idx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (idx === -1) return null;
    const [removed] = player.hand.splice(idx, 1);
    return removed ?? null;
}

export function detachUnitCommand(player: PlayerState, unit: UnitOnField): CardInstance | null {
    if (!unit.attachedCommand) return null;
    const cmd = unit.attachedCommand;
    player.commandDiscard.push(cmd);
    unit.attachedCommand = null;
    return cmd;
}

export function discardUnitToZones(player: PlayerState, unit: UnitOnField) {
    player.discard.push(unit.character);
    detachUnitCommand(player, unit);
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

export function popTopCommand(state: GameState, player: PlayerState): CardInstance | null {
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