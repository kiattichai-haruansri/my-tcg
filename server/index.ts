import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import { join, resolve } from 'node:path';
import type { BaseCard, GameState, CardInstance, PlayerState } from '../shared/types';
import allCards from '../shared/cards.json';
import {
    activateCommand,
    attackUnit,
    createInitialState,
    discardFromHand,
    discardUnit,
    drawCard,
    nextPhase,
    playCard,
    replaceCommand,
    resolvePendingAction,
    toggleRest,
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

const catalogById = new Map<string, CatalogCard>(
    (allCards as CatalogCard[]).map((c) => [c.id, c])
);

function shuffleArray<T>(arr: T[]): T[] {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [copy[i], copy[j]] = [copy[j]!, copy[i]!];
    }
    return copy;
}

const handleActivateCmd = ({ params, body, set }: { params: { roomId: string }; body: unknown; set: { status?: number | string } }) => {
    const { token, slotIndex } = (body ?? {}) as { token?: string; slotIndex?: number };
    const auth = getAuthorizedRoom(params.roomId, token);
    if (!auth) {
        set.status = 401;
        return { error: 'Unauthorized' };
    }
    const setupBlock = ensureSetupCompleted(auth.room, set);
    if (setupBlock) return setupBlock;
    if (auth.room.state.activePlayerId !== auth.viewerId) {
        set.status = 403;
        return { error: 'ไม่ใช่เทิร์นของคุณ' };
    }
    if (typeof slotIndex !== 'number' || !Number.isInteger(slotIndex)) {
        set.status = 400;
        return { error: 'slotIndex ไม่ถูกต้อง' };
    }
    activateCommand(auth.room.state, auth.viewerId, slotIndex);
    broadcastRoom(auth.room);
    return sanitizeStateForViewer(auth.room.state, auth.viewerId);
};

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

const rooms = new Map<string, Room>();

const makeRoomId = () => Math.random().toString(36).slice(2, 6).toUpperCase();
const makeToken = () => crypto.randomUUID();

function maskCards(cards: CardInstance[]): CardInstance[] {
    return cards.map((c) => ({
        instanceId: c.instanceId,
        card: {
            ...c.card,
            name: 'Hidden',
            text: '',
            attackElements: undefined,
            weaknesses: undefined,
        },
    }));
}

function sanitizePlayer(player: PlayerState, isSelf: boolean): PlayerState {
    if (isSelf) return player;
    return {
        ...player,
        hand: maskCards(player.hand),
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

function getAuthorizedRoom(roomId: string, token?: string) {
    const room = rooms.get(roomId.toUpperCase());
    if (!room) return null;
    if (!token) return null;
    let viewerId: PlayerId | null = null;
    if (room.tokens.P1 === token) viewerId = 'P1';
    if (room.tokens.P2 === token) viewerId = 'P2';
    if (!viewerId) return null;
    return { room, viewerId };
}

function ensureSetupCompleted(room: Room, set: { status?: number | string }): { error: string } | null {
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
    const skill1 = takeTutorialCard(p1Pool, ['SKL_02'], 'Skill');
    const cmdFodder = takeTutorialCard(p1Pool, ['CMD_01', 'CMD_02'], 'Command');
    const char2 = takeTutorialCard(p1Pool, ['CHAR_02'], 'Character');

    const presetHand = [char1, skill1, cmdFodder, char2].filter(Boolean) as CardInstance[];
    if (presetHand.length > 0) {
        p1.hand = presetHand;
    }

    // จัดลำดับท็อปกอง P1 ให้จั่ว CHAR_08 กับ SKL_05 ในเทิร์นถัดๆ ไป
    moveCardToTop(p1Pool, 'SKL_05');
    moveCardToTop(p1Pool, 'CHAR_08');
    p1.mainDeck = p1Pool;

    if (!Array.isArray(p2.slots) || p2.slots.length === 0) {
        p2.slots = [null, null, null];
    }

    const p2Pool = [...p2.hand, ...p2.mainDeck];
    const dummyChar = takeTutorialCard(p2Pool, ['CHAR_04'], 'Character');
    const dummyCmd = takeTutorialCard(p2.commandDeck, ['CMD_01'], 'Command') ?? p2.commandDeck.shift() ?? null;

    if (dummyChar) {
        p2.slots[0] = {
            instanceId: `tut-p2-${dummyChar.instanceId}`,
            character: dummyChar,
            attachedCommand: dummyCmd,
            isRest: false,
            summonedTurn: 1,
        };
    }

    // เตรียม CHAR_02 ไว้บนมือ/ท็อปกอง P2 ให้บอทลงใน T1 Auto
    const p2NextChar = takeTutorialCard(p2Pool, ['CHAR_02'], 'Character');
    if (p2NextChar) {
        p2.hand = [p2NextChar, ...p2.hand.filter((c) => c.card.type !== 'Character').slice(0, 2)];
    }
    p2.mainDeck = p2Pool;

    state.phase = 'MAIN';
    state.activePlayerId = 'P1';
    state.setupPhase = 'DONE';
    state.logs.push('Tutorial: ล็อกมือ P1 (CHAR_01, SKL_02, CMD_01, CHAR_02) และเป้า P2 (CHAR_04) แล้ว');
}

function clearTutorialTimer(room: Room) {
    if (room.tutorialTimer) {
        clearTimeout(room.tutorialTimer);
        room.tutorialTimer = undefined;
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
            const p2 = room.state.players.P2;
            const slot0 = p2?.slots?.[0];

            // เทิร์น 1+: ลง Character 1 ใบถ้ามีช่องว่าง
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

            // เทิร์น 2+: ถ้าช่อง 0 ของ P2 มีตัวละครที่ยังไม่ isRest ให้ลองโจมตี 1 ครั้ง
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
                room.state.pendingAction = null;
            }

            nextPhase(room.state);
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

const app = new Elysia()
    .use(cors())
    // สร้างห้องใหม่ (คนสร้างได้นั่ง P1, รองรับ mode: 'tutorial' และ deck)
    .post('/rooms', ({ body }) => {
        const payload = body as { mode?: RoomMode; deck?: DeckInput } | undefined;
        const mode: RoomMode = payload?.mode === 'tutorial' ? 'tutorial' : 'normal';
        const id = makeRoomId();
        const token = makeToken();
        const state = createInitialState(allCards as any);

        if (mode === 'tutorial') {
            applyTutorialPreset(state);
        } else {
            state.setupPhase = 'WAITING_P2';
            state.coinWinnerId = undefined;
            state.firstPlayerId = undefined;
            if (payload?.deck && state.players.P1) {
                applyDeckToPlayer(state.players.P1, payload.deck, catalogById, shuffleArray);
                state.logs.push(`P1 ใช้เด็ค: ${payload.deck.name ?? 'Custom Deck'}`);
            }
        }

        const room: Room = {
            id,
            mode,
            state,
            tokens: { P1: token },
            decks: mode === 'normal' && payload?.deck ? { P1: payload.deck } : {},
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
    })
    // เข้าห้อง (เพื่อนได้นั่ง P2, รองรับ deck)
    .post('/rooms/:roomId/join', ({ params, body, set }) => {
        const room = rooms.get(params.roomId.toUpperCase());
        if (!room) {
            set.status = 404;
            return { error: 'ไม่พบห้องนี้' };
        }
        if (room.tokens.P2) {
            set.status = 409;
            return { error: 'ห้องเต็มแล้ว (2/2)' };
        }

        const payload = body as { deck?: DeckInput } | undefined;
        if (room.mode === 'normal') {
            if (payload?.deck && room.state.players.P2) {
                applyDeckToPlayer(room.state.players.P2, payload.deck, catalogById, shuffleArray);
                room.decks.P2 = payload.deck;
                room.state.logs.push(`P2 ใช้เด็ค: ${payload.deck.name ?? 'Custom Deck'}`);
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
    })
    // เลือกเริ่มก่อน/หลัง หลังชนะสุ่มเหรียญ
    .post('/rooms/:roomId/setup/choose-order', ({ params, body, set }) => {
        const { token, choice } = body as {
            token: string;
            choice: 'FIRST' | 'SECOND';
        };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        if (auth.room.mode !== 'normal' || auth.room.state.setupPhase !== 'CHOOSE_ORDER') {
            set.status = 409;
            return { error: 'ไม่อยู่ในขั้นตอนเลือกคนเริ่มก่อน/หลัง' };
        }
        if (auth.room.state.coinWinnerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่ผู้มีสิทธิ์เลือกคนเริ่มก่อน/หลัง' };
        }
        if (choice !== 'FIRST' && choice !== 'SECOND') {
            set.status = 400;
            return { error: 'ตัวเลือกต้องเป็น FIRST หรือ SECOND' };
        }

        setTurnOrderChoice(auth.room, auth.viewerId, choice);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    // เปลี่ยนมือเริ่มต้น (Mulligan)
    .post('/rooms/:roomId/mulligan', ({ params, body, set }) => {
        const { token, instanceIds } = body as {
            token: string;
            instanceIds?: string[];
        };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        if (auth.room.mode !== 'normal' || auth.room.state.setupPhase !== 'MULLIGAN') {
            set.status = 409;
            return { error: 'ไม่ได้อยู่ในเฟส Mulligan' };
        }
        if (auth.room.state.mulliganDone?.[auth.viewerId]) {
            set.status = 409;
            return { error: 'ยืนยันมือเริ่มต้นไปแล้ว' };
        }

        resolveMulligan(auth.room.state, auth.viewerId, instanceIds ?? [], INITIAL_HAND_SIZE);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    // ดึง state ปัจจุบันตามสิทธิ์
    .get('/rooms/:roomId/state', ({ params, query, set }) => {
        const auth = getAuthorizedRoom(params.roomId, query.token as string | undefined);
        if (!auth) {
            set.status = 401;
            return { error: 'ไม่มีสิทธิ์เข้าถึงห้องนี้' };
        }
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    // รีเซ็ตเกมในห้อง (คงเด็คที่บันทึกไว้ของ P1 / P2 ในโหมด normal)
    .post('/rooms/:roomId/game/reset', ({ params, body, set }) => {
        const auth = getAuthorizedRoom(params.roomId, (body as any)?.token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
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
    })
    // เล่นการ์ดจากมือ
    .post('/rooms/:roomId/game/play', ({ params, body, set }) => {
        const { token, instanceId, slotIndex } = body as {
            token: string;
            instanceId: string;
            slotIndex?: number;
        };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        playCard(auth.room.state, auth.viewerId, instanceId, slotIndex);
        broadcastRoom(auth.room);
        scheduleTutorialP2(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/game/draw', ({ params, body, set }) => {
        const { token } = body as { token: string };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        drawCard(auth.room.state, auth.viewerId, 1);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/game/next-phase', ({ params, body, set }) => {
        const { token } = body as { token: string };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        nextPhase(auth.room.state);
        broadcastRoom(auth.room);
        scheduleTutorialP2(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/unit/toggle-rest', ({ params, body, set }) => {
        const { token, slotIndex } = body as { token: string; slotIndex: number };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        toggleRest(auth.room.state, auth.viewerId, slotIndex);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/unit/replace-command', ({ params, body, set }) => {
        const { token, slotIndex, discardInstanceId } = body as {
            token: string;
            slotIndex: number;
            discardInstanceId: string;
        };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        replaceCommand(auth.room.state, auth.viewerId, slotIndex, discardInstanceId);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/unit/discard', ({ params, body, set }) => {
        const { token, slotIndex } = body as { token: string; slotIndex: number };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        discardUnit(auth.room.state, auth.viewerId, slotIndex);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/unit/attack', ({ params, body, set }) => {
        const { token, slotIndex } = body as { token: string; slotIndex: number };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        attackUnit(auth.room.state, auth.viewerId, slotIndex);
        broadcastRoom(auth.room);
        scheduleTutorialP2(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/cmd/activate', handleActivateCmd)
    .post('/rooms/:roomId/unit/activate-command', handleActivateCmd)
    .post('/rooms/:roomId/hand/discard', ({ params, body, set }) => {
        const { token, instanceId } = body as { token: string; instanceId: string };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        discardFromHand(auth.room.state, auth.viewerId, instanceId);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/pending/resolve', ({ params, body, set }) => {
        const { token, ...answer } = body as { token: string; [k: string]: unknown };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        const setupBlock = ensureSetupCompleted(auth.room, set);
        if (setupBlock) return setupBlock;
        if (auth.room.state.pendingAction?.playerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่ผู้ที่ต้องตัดสินใจตอนนี้' };
        }
        resolvePendingAction(auth.room.state, auth.viewerId, answer as any);
        broadcastRoom(auth.room);
        scheduleTutorialP2(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    // WebSocket สำหรับซิงก์เรียลไทม์ทั้ง 2 จอ
    .ws('/ws/:roomId', {
        query: t.Object({ token: t.String() }),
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
    .post('/rooms/:roomId/leave', async ({ params, body, set }) => {
        const roomId = params.roomId.toUpperCase();
        const token = (body as { token?: string } | undefined)?.token;
        const auth = getAuthorizedRoom(roomId, token);

        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }

        const { room, viewerId } = auth;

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
    })
    .listen(3000);

console.log(`Server listening on http://localhost:${app.server?.port}`);

const distDir = resolve(import.meta.dir, '../client/dist');

app.get('/*', async ({ path, set }) => {
    if (path.startsWith('/rooms') || path.startsWith('/ws')) {
        set.status = 404;
        return { error: 'Not found' };
    }

    const relativePath = path === '/' ? 'index.html' : path.replace(/^\/+/, '');
    const candidate = resolve(distDir, relativePath);

    if (!candidate.startsWith(distDir)) {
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
});