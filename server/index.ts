import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import { join, resolve, sep } from 'node:path';
import type { BaseCard, GameState, CardInstance, PlayerState } from '../shared/types';
import allCards from '../shared/cards.json';
import {
    activateCommand,
    attackUnit,
    createInitialState,
    nextPhase,
    playCard,
    replaceCommand,
    resolvePendingAction,
    resolveMulligan,
    startMulligan,
} from './engine';

type PlayerId = 'P1' | 'P2';
type RoomMode = 'normal' | 'tutorial';

interface DeckInput {
    id?: string;
    name?: string;
    mainDeckIds?: string[];
    commandDeckIds?: string[];
}

type CatalogCard = BaseCard & { count?: number };

const INITIAL_HAND_SIZE = 5;

// --- Shared Elysia Schemas (Step 2) ---
const RoomParamsSchema = t.Object({
    roomId: t.String({ minLength: 1 }),
});

const TokenBodySchema = t.Object({
    token: t.String({ minLength: 1 }),
});

const SlotIndexSchema = t.Integer({ minimum: 0, maximum: 2 });

const DeckInputSchema = t.Object({
    id: t.Optional(t.String()),
    name: t.Optional(t.String()),
    mainDeckIds: t.Optional(t.Array(t.String())),
    commandDeckIds: t.Optional(t.Array(t.String())),
});

const PendingAnswerBodySchema = t.Object({
    token: t.String({ minLength: 1 }),
    skip: t.Optional(t.Boolean()),
    cardInstanceIds: t.Optional(t.Array(t.String())),
    slots: t.Optional(
        t.Array(
            t.Object({
                ownerId: t.String(),
                slotIndex: SlotIndexSchema,
            })
        )
    ),
});

const catalogById = new Map<string, CatalogCard>(
    (allCards as CatalogCard[]).map((c) => [c.id, c])
);

const normalizeRoomId = (roomId: string) => roomId.trim().toUpperCase();

function shuffleArray<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
}

function buildDeckFromIds(
    ids: string[] | undefined,
    catalog: Map<string, CatalogCard>,
    prefix: string,
    filterType: 'NON_COMMAND' | 'COMMAND'
): CardInstance[] | null {
    if (!Array.isArray(ids) || ids.length === 0) return null;

    const counts = new Map<string, number>();
    const instances: CardInstance[] = [];

    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        if (typeof id !== 'string') continue;
        const card = catalog.get(id);
        if (!card) continue;

        if (filterType === 'COMMAND' && card.type !== 'Command') continue;
        if (filterType === 'NON_COMMAND' && card.type === 'Command') continue;

        const nextCount = (counts.get(id) ?? 0) + 1;
        const maxCount = card.count ?? 4;
        if (nextCount > maxCount) continue;
        counts.set(id, nextCount);

        instances.push({
            instanceId: `${prefix}-${id}-${i}-${crypto.randomUUID().slice(0, 6)}`,
            card,
        });
    }

    return instances.length > 0 ? instances : null;
}

function applyDeckToPlayer(
    player: PlayerState,
    deckInput: DeckInput | undefined,
    catalog: Map<string, CatalogCard>,
    shuffleFn: <T>(arr: T[]) => T[]
) {
    const customMain = buildDeckFromIds(deckInput?.mainDeckIds, catalog, player.id, 'NON_COMMAND');
    const customCmd = buildDeckFromIds(deckInput?.commandDeckIds, catalog, player.id, 'COMMAND');

    if (customMain) {
        player.mainDeck = shuffleFn(customMain);
        player.hand = [];
        for (let i = 0; i < Math.min(INITIAL_HAND_SIZE, player.mainDeck.length); i++) {
            const drawn = player.mainDeck.shift();
            if (drawn) player.hand.push(drawn);
        }
    }

    if (customCmd) {
        player.commandDeck = shuffleFn(customCmd);
    }
}

interface Room {
    id: string;
    mode: RoomMode;
    state: GameState;
    tokens: { P1?: string; P2?: string };
    decks: { P1?: DeckInput; P2?: DeckInput };
    sockets: Set<{ send: (data: string) => void; viewerId: PlayerId }>;
    tutorialTimer?: ReturnType<typeof setTimeout>;
}

interface AuthorizedRoom {
    room: Room;
    viewerId: PlayerId;
}

const rooms = new Map<string, Room>();

const makeRoomId = () => Math.random().toString(36).slice(2, 6).toUpperCase();
const makeToken = () => crypto.randomUUID();

function maskCards(cards: CardInstance[]): CardInstance[] {
    return cards.map((_, i) => ({
        instanceId: `hidden-${i}`,
        card: { id: 'HIDDEN', name: 'Hidden', type: 'Character', color: 'White', cost: 0, text: '' },
    }));
}

function sanitizePlayer(player: PlayerState, isSelf: boolean): PlayerState {
    return {
        ...player,
        hand: isSelf ? player.hand : maskCards(player.hand),
        mainDeck: maskCards(player.mainDeck),
        commandDeck: maskCards(player.commandDeck),
    };
}

function sanitizeStateForViewer(state: GameState, viewerId: PlayerId): GameState {
    const otherId: PlayerId = viewerId === 'P1' ? 'P2' : 'P1';
    const showPending =
        state.pendingAction && state.pendingAction.playerId === viewerId
            ? state.pendingAction
            : null;

    return {
        ...state,
        pendingAction: showPending,
        players: {
            ...state.players,
            [viewerId]: sanitizePlayer(state.players[viewerId]!, true),
            [otherId]: sanitizePlayer(state.players[otherId]!, false),
        },
    };
}

function broadcastRoom(room: Room) {
    for (const client of room.sockets) {
        const view = sanitizeStateForViewer(room.state, client.viewerId);
        client.send(JSON.stringify({ type: 'STATE', state: view }));
    }
}

function getAuthorizedRoom(roomId: string, token?: string): AuthorizedRoom | null {
    const room = rooms.get(normalizeRoomId(roomId));
    if (!room || !token) return null;
    let viewerId: PlayerId | null = null;
    if (room.tokens.P1 === token) viewerId = 'P1';
    if (room.tokens.P2 === token) viewerId = 'P2';
    if (!viewerId) return null;
    return { room, viewerId };
}

// --- Room Auth & Guard Helpers (Step 3) ---
function authorizeRoom(
    roomId: string,
    token: string | undefined,
    set: { status?: number | string },
    unauthorizedMessage = 'Unauthorized'
): { ok: true; auth: AuthorizedRoom } | { ok: false; error: { error: string } } {
    const auth = getAuthorizedRoom(roomId, token);
    if (!auth) {
        set.status = 401;
        return { ok: false, error: { error: unauthorizedMessage } };
    }
    return { ok: true, auth };
}

function ensureSetupCompleted(
    room: Room,
    set: { status?: number | string }
): { error: string } | null {
    const phase = room.state.setupPhase;
    if (room.mode !== 'normal' || !phase || phase === 'DONE') {
        return null;
    }
    set.status = 409;
    if (phase === 'WAITING_P2') return { error: 'รอผู้เล่นคนที่ 2 เข้าห้องก่อน' };
    if (phase === 'CHOOSE_ORDER') return { error: 'ต้องเลือกคนเริ่มก่อน/หลังให้เสร็จก่อน' };
    if (phase === 'MULLIGAN') return { error: 'ต้องเปลี่ยนมือเริ่มต้น (Mulligan) ให้เสร็จก่อน' };
    return { error: 'ยังไม่จบขั้นตอนเตรียมเกม' };
}

function ensureTurnReady(
    auth: AuthorizedRoom,
    set: { status?: number | string }
): { error: string } | null {
    const setupBlock = ensureSetupCompleted(auth.room, set);
    if (setupBlock) return setupBlock;
    if (auth.room.state.activePlayerId !== auth.viewerId) {
        set.status = 403;
        return { error: 'ไม่ใช่เทิร์นของคุณ' };
    }
    return null;
}

function ensurePendingActor(
    auth: AuthorizedRoom,
    set: { status?: number | string }
): { error: string } | null {
    const setupBlock = ensureSetupCompleted(auth.room, set);
    if (setupBlock) return setupBlock;
    if (auth.room.state.pendingAction?.playerId !== auth.viewerId) {
        set.status = 403;
        return { error: 'ไม่ใช่ผู้ที่ต้องตัดสินใจตอนนี้' };
    }
    return null;
}

function takeCardById(pool: CardInstance[], cardId: string): CardInstance | undefined {
    const idx = pool.findIndex((c) => c.card.id === cardId);
    if (idx === -1) return undefined;
    return pool.splice(idx, 1)[0];
}

function takeTutorialCard(
    pool: CardInstance[],
    preferredIds: string[],
    fallbackType?: string
): CardInstance | undefined {
    for (const id of preferredIds) {
        const found = takeCardById(pool, id);
        if (found) return found;
    }
    if (fallbackType) {
        return takeCardByType(pool, fallbackType);
    }
    return undefined;
}

function takeCardByType(pool: CardInstance[], type: string): CardInstance | undefined {
    const idx = pool.findIndex((c) => c.card.type === type);
    if (idx === -1) return undefined;
    return pool.splice(idx, 1)[0];
}

function moveCardToTop(pool: CardInstance[], cardId: string) {
    const idx = pool.findIndex((c) => c.card.id === cardId);
    if (idx === -1) return;
    const [card] = pool.splice(idx, 1);
    if (card) pool.unshift(card);
}

function applyTutorialPreset(state: GameState) {
    const p1 = state.players.P1;
    const p2 = state.players.P2;
    if (!p1 || !p2) return;

    const p1Pool = [...p1.hand, ...p1.mainDeck];

    const char1 = takeTutorialCard(p1Pool, ['CHAR_01'], 'Character');
    const skillShift = takeTutorialCard(p1Pool, ['SKL_13', 'SKL_02'], 'Skill');
    const skillPenalty = takeTutorialCard(p1Pool, ['SKL_04', 'SKL_01'], 'Skill');
    const char3 = takeTutorialCard(p1Pool, ['CHAR_03'], 'Character');
    const char2 = takeTutorialCard(p1Pool, ['CHAR_02'], 'Character');

    const presetHand = [char1, skillShift, skillPenalty, char3, char2].filter(Boolean) as CardInstance[];
    if (presetHand.length > 0) {
        p1.hand = presetHand;
    }

    // mainDeck.pop() ดึงจากท้าย array -> push ไว้ท้ายสุดเพื่อให้เป็นใบถัดไปที่จั่วได้
    const topMain = takeTutorialCard(p1Pool, ['CHAR_08', 'SKL_05']);
    p1.mainDeck = p1Pool;
    if (topMain) p1.mainDeck.push(topMain);

    // commandDeck.pop() ดึงจากท้าย array -> เรียงลำดับการเปิด Command ใหม่ให้คาดเดาได้
    const trigCmd = takeTutorialCard(p1.commandDeck, ['CMD_TRIG_01'], 'Command');
    const normalCmd = takeTutorialCard(p1.commandDeck, ['CMD_01', 'CMD_02'], 'Command');
    if (trigCmd) p1.commandDeck.push(trigCmd);
    if (normalCmd) p1.commandDeck.push(normalCmd);

    if (!Array.isArray(p2.slots) || p2.slots.length === 0) {
        p2.slots = [null, null, null];
    }

    const p2Pool = [...p2.hand, ...p2.mainDeck];
    const dummyChar = takeTutorialCard(p2Pool, ['CHAR_02', 'CHAR_04'], 'Character');
    const dummyCmd = takeTutorialCard(p2.commandDeck, ['CMD_02', 'CMD_01'], 'Command') ?? p2.commandDeck.pop() ?? null;

    if (dummyChar) {
        p2.slots[0] = {
            instanceId: `tut-p2-${dummyChar.instanceId}`,
            character: dummyChar,
            attachedCommand: dummyCmd,
            isRest: false,
            usedCmdThisTurn: false,
            overwrittenThisTurn: false,
            summonedTurn: 0,
        };
    }

    const p2NextChar = takeTutorialCard(p2Pool, ['CHAR_04', 'CHAR_01'], 'Character');
    if (p2NextChar) {
        p2.hand = [p2NextChar, ...p2.hand.filter((c) => c.card.type !== 'Character').slice(0, 2)];
    }
    p2.mainDeck = p2Pool;

    state.phase = 'MAIN';
    state.activePlayerId = 'P1';
    state.turnNumber = 1;
    p1.turnCount = 1;
    p2.turnCount = 1;
    state.setupPhase = 'DONE';
    state.logs.push('Tutorial: โหลด preset มือ fix (CHAR_01/SKL_13/SKL_04/CHAR_03/CHAR_02) และเป้า P2 แล้ว');
}

function clearTutorialTimer(room: Room) {
    if (room.tutorialTimer) {
        clearTimeout(room.tutorialTimer);
        room.tutorialTimer = undefined;
    }
}

function discardCardFromHand(state: GameState, playerId: PlayerId, instanceId: string) {
    const player = state.players[playerId];
    if (!player) {
        throw new Error('ไม่พบข้อมูลผู้เล่น');
    }

    const idx = player.hand.findIndex((c) => c.instanceId === instanceId);
    if (idx === -1) {
        throw new Error('ไม่พบการ์ดบนมือที่ต้องการทิ้ง');
    }

    const [discarded] = player.hand.splice(idx, 1);
    if (!discarded) {
        throw new Error('ไม่สามารถทิ้งการ์ดได้');
    }

    if (Array.isArray(player.discard)) {
        player.discard.push(discarded);
    }

    state.logs.push(`${playerId} ทิ้ง ${discarded.card.name}`);
}

function hasExcessHand(state: GameState, playerId: string): boolean {
    const player = state.players[playerId as PlayerId];
    if (!player) return false;
    return player.hand.length > player.maxHandSize;
}

function autoFinishEndPhaseIfReady(room: Room) {
    let guard = 0;
    while (
        room.state.phase === 'END' &&
        !room.state.winnerId &&
        !room.state.pendingAction &&
        guard < 4
    ) {
        const activeId = room.state.activePlayerId as PlayerId;
        if (hasExcessHand(room.state, activeId)) {
            break;
        }
        nextPhase(room.state);
        guard++;
    }
}

function scheduleTutorialP2(room: Room) {
    clearTutorialTimer(room);
    if (room.mode !== 'tutorial') return;
    if (room.state.winnerId) return;
    if (room.state.activePlayerId !== 'P2') return;

    room.tutorialTimer = setTimeout(() => {
        room.tutorialTimer = undefined;
        if (room.mode !== 'tutorial' || room.state.winnerId) return;

        let guard = 0;
        while (room.state.activePlayerId === 'P2' && !room.state.winnerId && guard < 12) {
            if (room.state.pendingAction?.playerId === 'P2') {
                const pending = room.state.pendingAction;
                const isOptional = pending.type !== 'INFO_VIEW' && pending.optional;
                if (isOptional) {
                    try {
                        resolvePendingAction(room.state, 'P2', { skip: true });
                    } catch (err) {
                        console.warn('[TUTORIAL P2 skip pending]', err);
                    }
                }
                if (room.state.pendingAction?.playerId === 'P2') {
                    break;
                }
            }
            const p2 = room.state.players.P2;
            const slot0 = p2?.slots?.[0];

            if (room.state.phase === 'MAIN' && p2) {
                const emptySlot = p2.slots.findIndex((s) => s === null);
                const handCharIdx = p2.hand.findIndex((c) => c.card.type === 'Character');
                if (emptySlot >= 0 && handCharIdx >= 0) {
                    const card = p2.hand[handCharIdx]!;
                    try {
                        playCard(room.state, 'P2', card.instanceId, emptySlot);
                        room.state.logs.push(`Tutorial Auto: P2 ลง ${card.card.name} ที่ช่อง ${emptySlot + 1}`);
                    } catch (err) {
                        console.warn('[TUTORIAL P2 playCard]', err);
                    }
                }
            }

            if (
                room.state.turnNumber >= 2 &&
                !room.state.pendingAction &&
                slot0?.character &&
                !slot0.isRest
            ) {
                try {
                    attackUnit(room.state, 'P2', 0);
                    room.state.logs.push(`Tutorial Auto: P2 สั่งโจมตีจากช่อง 1 (Turn ${room.state.turnNumber})`);
                } catch (err) {
                    console.warn('[TUTORIAL P2 attackUnit]', err);
                }
            }

            if (room.state.pendingAction?.playerId === 'P2') {
                break;
            }

            nextPhase(room.state);
            autoFinishEndPhaseIfReady(room);
            guard++;
        }

        broadcastRoom(room);
    }, 650);
}

function setTurnOrderChoice(room: Room, chooserId: PlayerId, choice: 'FIRST' | 'SECOND') {
    const otherId: PlayerId = chooserId === 'P1' ? 'P2' : 'P1';
    const firstPlayerId: PlayerId = choice === 'FIRST' ? chooserId : otherId;

    room.state.firstPlayerId = firstPlayerId;
    room.state.activePlayerId = firstPlayerId;
    room.state.setupPhase = 'MULLIGAN';
    room.state.logs.push(
        `${chooserId} เลือก${choice === 'FIRST' ? 'เริ่มก่อน (First)' : 'เริ่มหลัง (Second)'} → ${firstPlayerId} เริ่ม Turn 1`
    );

    startMulligan(room.state, INITIAL_HAND_SIZE);
}

const handleActivateCmd = ({
    params,
    body,
    set,
}: {
    params: { roomId: string };
    body: { token: string; slotIndex: number };
    set: { status?: number | string };
}) => {
    const authRes = authorizeRoom(params.roomId, body.token, set);
    if (!authRes.ok) return authRes.error;
    const { auth } = authRes;

    const turnBlock = ensureTurnReady(auth, set);
    if (turnBlock) return turnBlock;

    try {
        activateCommand(auth.room.state, auth.viewerId, body.slotIndex);
    } catch (err) {
        set.status = 400;
        return { error: err instanceof Error ? err.message : 'ไม่สามารถใช้ Command ได้' };
    }
    broadcastRoom(auth.room);
    return sanitizeStateForViewer(auth.room.state, auth.viewerId);
};

const distDir = resolve(import.meta.dir, '../client/dist');
const distPrefix = distDir.endsWith(sep) ? distDir : `${distDir}${sep}`;

const app = new Elysia()
    .use(cors())
    .onError(({ code, error, set }) => {
        if (code === 'VALIDATION') {
            set.status = 422;
            return { error: 'ข้อมูลที่ส่งมาไม่ถูกต้องตามรูปแบบ', details: error.message };
        }
        if (code === 'NOT_FOUND') {
            set.status = 404;
            return { error: 'Not found' };
        }
        const status = typeof set.status === 'number' ? set.status : 500;
        set.status = status;
        return {
            error: error instanceof Error ? error.message : 'Internal Server Error',
        };
    })
    .post(
        '/rooms',
        ({ body }) => {
            const mode: RoomMode = body?.mode === 'tutorial' ? 'tutorial' : 'normal';
            const id = makeRoomId();
            const token = makeToken();
            const state = createInitialState(allCards as any);

            if (mode === 'tutorial') {
                applyTutorialPreset(state);
            } else {
                state.setupPhase = 'WAITING_P2';
                state.coinWinnerId = undefined;
                state.firstPlayerId = undefined;
                if (body?.deck && state.players.P1) {
                    applyDeckToPlayer(state.players.P1, body.deck, catalogById, shuffleArray);
                    state.logs.push(`P1 ใช้เด็ค: ${body.deck.name ?? 'Custom Deck'}`);
                }
            }

            const room: Room = {
                id,
                mode,
                state,
                tokens: { P1: token },
                decks: mode === 'normal' && body?.deck ? { P1: body.deck } : {},
                sockets: new Set(),
            };
            rooms.set(id, room);
            return {
                roomId: id,
                mode,
                playerId: 'P1' as PlayerId,
                token,
                state: sanitizeStateForViewer(room.state, 'P1'),
            };
        },
        {
            body: t.Optional(
                t.Object({
                    mode: t.Optional(t.Union([t.Literal('normal'), t.Literal('tutorial')])),
                    deck: t.Optional(DeckInputSchema),
                })
            ),
        }
    )
    .post(
        '/rooms/:roomId/join',
        ({ params, body, set }) => {
            const room = rooms.get(normalizeRoomId(params.roomId));
            if (!room) {
                set.status = 404;
                return { error: 'ไม่พบห้องนี้' };
            }
            if (room.tokens.P2) {
                set.status = 409;
                return { error: 'ห้องเต็มแล้ว (2/2)' };
            }

            if (room.mode === 'normal') {
                if (body?.deck && room.state.players.P2) {
                    applyDeckToPlayer(room.state.players.P2, body.deck, catalogById, shuffleArray);
                    room.decks.P2 = body.deck;
                    room.state.logs.push(`P2 ใช้เด็ค: ${body.deck.name ?? 'Custom Deck'}`);
                }
                const coinWinnerId: PlayerId = Math.random() < 0.5 ? 'P1' : 'P2';
                room.state.coinWinnerId = coinWinnerId;
                room.state.setupPhase = 'CHOOSE_ORDER';
                room.state.logs.push(`สุ่มเหรียญเสร็จ: ${coinWinnerId} ได้สิทธิ์เลือกเริ่มก่อน/หลัง`);
            }

            const token = makeToken();
            room.tokens.P2 = token;
            broadcastRoom(room);
            return {
                roomId: room.id,
                mode: room.mode,
                playerId: 'P2' as PlayerId,
                token,
                state: sanitizeStateForViewer(room.state, 'P2'),
            };
        },
        {
            params: RoomParamsSchema,
            body: t.Optional(
                t.Object({
                    deck: t.Optional(DeckInputSchema),
                })
            ),
        }
    )
    .post(
        '/rooms/:roomId/setup/choose-order',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            if (auth.room.mode !== 'normal' || auth.room.state.setupPhase !== 'CHOOSE_ORDER') {
                set.status = 409;
                return { error: 'ไม่อยู่ในขั้นตอนเลือกคนเริ่มก่อน/หลัง' };
            }
            if (auth.room.state.coinWinnerId !== auth.viewerId) {
                set.status = 403;
                return { error: 'ไม่ใช่ผู้มีสิทธิ์เลือกคนเริ่มก่อน/หลัง' };
            }

            setTurnOrderChoice(auth.room, auth.viewerId, body.choice);
            broadcastRoom(auth.room);
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: t.Object({
                token: t.String({ minLength: 1 }),
                choice: t.Union([t.Literal('FIRST'), t.Literal('SECOND')]),
            }),
        }
    )
    .post(
        '/rooms/:roomId/mulligan',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            if (auth.room.mode !== 'normal' || auth.room.state.setupPhase !== 'MULLIGAN') {
                set.status = 409;
                return { error: 'ไม่ได้อยู่ในเฟส Mulligan' };
            }
            if (auth.room.state.mulliganDone?.[auth.viewerId]) {
                set.status = 409;
                return { error: 'ยืนยันมือเริ่มต้นไปแล้ว' };
            }

            try {
                resolveMulligan(auth.room.state, auth.viewerId, body.instanceIds ?? [], INITIAL_HAND_SIZE);
            } catch (err) {
                set.status = 400;
                return { error: err instanceof Error ? err.message : 'Mulligan ไม่สำเร็จ' };
            }
            broadcastRoom(auth.room);
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: t.Object({
                token: t.String({ minLength: 1 }),
                instanceIds: t.Optional(t.Array(t.String())),
            }),
        }
    )
    .post(
        '/rooms/:roomId/hand/discard',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            const turnBlock = ensureTurnReady(auth, set);
            if (turnBlock) return turnBlock;

            const prevActive = auth.room.state.activePlayerId;

            try {
                discardCardFromHand(auth.room.state, auth.viewerId, body.instanceId);
            } catch (err) {
                set.status = 400;
                return { error: err instanceof Error ? err.message : 'ทิ้งการ์ดไม่สำเร็จ' };
            }

            if (auth.room.state.phase === 'END') {
                autoFinishEndPhaseIfReady(auth.room);
            }

            broadcastRoom(auth.room);
            if (auth.room.state.activePlayerId !== prevActive) {
                scheduleTutorialP2(auth.room);
            }
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: t.Object({
                token: t.String({ minLength: 1 }),
                instanceId: t.String({ minLength: 1 }),
            }),
        }
    )
    .get(
        '/rooms/:roomId/state',
        ({ params, query, set }) => {
            const authRes = authorizeRoom(params.roomId, query.token, set, 'ไม่มีสิทธิ์เข้าถึงห้องนี้');
            if (!authRes.ok) return authRes.error;
            return sanitizeStateForViewer(authRes.auth.room.state, authRes.auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            query: t.Object({
                token: t.String({ minLength: 1 }),
            }),
        }
    )
    .post(
        '/rooms/:roomId/game/reset',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            clearTutorialTimer(auth.room);
            const nextState = createInitialState(allCards as any);
            if (auth.room.mode === 'tutorial') {
                applyTutorialPreset(nextState);
            } else {
                if (auth.room.decks.P1 && nextState.players.P1) {
                    applyDeckToPlayer(nextState.players.P1, auth.room.decks.P1, catalogById, shuffleArray);
                }
                if (auth.room.decks.P2 && nextState.players.P2) {
                    applyDeckToPlayer(nextState.players.P2, auth.room.decks.P2, catalogById, shuffleArray);
                }
                if (auth.room.tokens.P2) {
                    const coinWinnerId: PlayerId = Math.random() < 0.5 ? 'P1' : 'P2';
                    nextState.coinWinnerId = coinWinnerId;
                    nextState.setupPhase = 'CHOOSE_ORDER';
                    nextState.logs.push(`รีเซ็ตเกม: สุ่มเหรียญให้ ${coinWinnerId} เลือกเริ่มก่อน/หลัง`);
                } else {
                    nextState.setupPhase = 'WAITING_P2';
                }
            }
            auth.room.state = nextState;
            broadcastRoom(auth.room);
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: TokenBodySchema,
        }
    )
    .post(
        '/rooms/:roomId/game/play',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            const turnBlock = ensureTurnReady(auth, set);
            if (turnBlock) return turnBlock;

            playCard(auth.room.state, auth.viewerId, body.instanceId, body.slotIndex);
            broadcastRoom(auth.room);
            scheduleTutorialP2(auth.room);
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: t.Object({
                token: t.String({ minLength: 1 }),
                instanceId: t.String({ minLength: 1 }),
                slotIndex: t.Optional(SlotIndexSchema),
            }),
        }
    )
    .post(
        '/rooms/:roomId/game/next-phase',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            const turnBlock = ensureTurnReady(auth, set);
            if (turnBlock) return turnBlock;

            const prevPhase = auth.room.state.phase;
            const prevActive = auth.room.state.activePlayerId;

            nextPhase(auth.room.state);
            if (prevPhase === 'END' || auth.room.state.phase === 'END') {
                autoFinishEndPhaseIfReady(auth.room);
            }

            broadcastRoom(auth.room);
            if (auth.room.state.activePlayerId !== prevActive) {
                scheduleTutorialP2(auth.room);
            }
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: TokenBodySchema,
        }
    )
    .post(
        '/rooms/:roomId/unit/replace-command',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            const turnBlock = ensureTurnReady(auth, set);
            if (turnBlock) return turnBlock;

            replaceCommand(auth.room.state, auth.viewerId, body.slotIndex, body.discardInstanceId);
            broadcastRoom(auth.room);
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: t.Object({
                token: t.String({ minLength: 1 }),
                slotIndex: SlotIndexSchema,
                discardInstanceId: t.String({ minLength: 1 }),
            }),
        }
    )
    .post(
        '/rooms/:roomId/unit/attack',
        ({ params, body, set }) => {
            const authRes = authorizeRoom(params.roomId, body.token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            const turnBlock = ensureTurnReady(auth, set);
            if (turnBlock) return turnBlock;

            attackUnit(auth.room.state, auth.viewerId, body.slotIndex);
            broadcastRoom(auth.room);
            scheduleTutorialP2(auth.room);
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: t.Object({
                token: t.String({ minLength: 1 }),
                slotIndex: SlotIndexSchema,
            }),
        }
    )
    .post('/rooms/:roomId/cmd/activate', handleActivateCmd, {
        params: RoomParamsSchema,
        body: t.Object({
            token: t.String({ minLength: 1 }),
            slotIndex: SlotIndexSchema,
        }),
    })
    .post('/rooms/:roomId/unit/activate-command', handleActivateCmd, {
        params: RoomParamsSchema,
        body: t.Object({
            token: t.String({ minLength: 1 }),
            slotIndex: SlotIndexSchema,
        }),
    })
    .post(
        '/rooms/:roomId/pending/resolve',
        ({ params, body, set }) => {
            const { token, ...answer } = body;
            const authRes = authorizeRoom(params.roomId, token, set);
            if (!authRes.ok) return authRes.error;
            const { auth } = authRes;

            const pendingBlock = ensurePendingActor(auth, set);
            if (pendingBlock) return pendingBlock;

            const prevActive = auth.room.state.activePlayerId;
            resolvePendingAction(auth.room.state, auth.viewerId, answer);
            autoFinishEndPhaseIfReady(auth.room);
            broadcastRoom(auth.room);
            if (auth.room.state.activePlayerId !== prevActive) {
                scheduleTutorialP2(auth.room);
            }
            return sanitizeStateForViewer(auth.room.state, auth.viewerId);
        },
        {
            params: RoomParamsSchema,
            body: PendingAnswerBodySchema,
        }
    )
    .ws('/ws/:roomId', {
        params: RoomParamsSchema,
        query: t.Object({ token: t.String({ minLength: 1 }) }),
        open(ws) {
            const auth = getAuthorizedRoom(ws.data.params.roomId, ws.data.query.token);
            if (!auth) {
                ws.close();
                return;
            }
            const entry = {
                send: (data: string) => ws.send(data),
                viewerId: auth.viewerId,
            };
            (ws.data as any).roomEntry = { room: auth.room, entry };
            auth.room.sockets.add(entry);
            ws.send(
                JSON.stringify({
                    type: 'STATE',
                    state: sanitizeStateForViewer(auth.room.state, auth.viewerId),
                })
            );
        },
        close(ws) {
            const ref = (ws.data as any).roomEntry;
            if (ref) ref.room.sockets.delete(ref.entry);
        },
    })
    .post(
        '/rooms/:roomId/leave',
        async ({ params, body, set }) => {
            const roomId = normalizeRoomId(params.roomId);
            const authRes = authorizeRoom(roomId, body.token, set);
            if (!authRes.ok) return authRes.error;

            const { room, viewerId } = authRes.auth;

            if (viewerId === 'P1') room.tokens.P1 = undefined;
            if (viewerId === 'P2') room.tokens.P2 = undefined;

            for (const client of [...room.sockets]) {
                if (client.viewerId === viewerId) {
                    room.sockets.delete(client);
                }
            }

            room.state.logs.push(`${viewerId} ออกจากห้อง`);

            if (!room.tokens.P1 && !room.tokens.P2 && room.sockets.size === 0) {
                clearTutorialTimer(room);
                rooms.delete(roomId);
                return { ok: true, roomDeleted: true };
            }

            broadcastRoom(room);
            return { ok: true, roomDeleted: false };
        },
        {
            params: RoomParamsSchema,
            body: TokenBodySchema,
        }
    )
    .get('/*', async ({ path, set }) => {
        if (path.startsWith('/rooms') || path.startsWith('/ws')) {
            set.status = 404;
            return { error: 'Not found' };
        }

        const relativePath = path === '/' ? 'index.html' : path.replace(/^\/+/, '');
        const candidate = resolve(distDir, relativePath);

        if (candidate !== distDir && !candidate.startsWith(distPrefix)) {
            set.status = 403;
            return 'Forbidden';
        }

        const file = Bun.file(candidate);
        if (await file.exists()) {
            return file;
        }

        const indexFile = Bun.file(join(distDir, 'index.html'));
        if (await indexFile.exists()) {
            return indexFile;
        }

        set.status = 404;
        return 'client/dist not found — run build first';
    })
    .listen(3000);

console.log(`Server listening on http://localhost:${app.server?.port}`);