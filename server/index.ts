// server/index.ts
import { Elysia, t } from 'elysia';
import { cors } from '@elysiajs/cors';
import type { GameState, CardInstance, PlayerState } from '../shared/types';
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
} from './engine';

type PlayerId = 'P1' | 'P2';

interface Room {
    id: string;
    state: GameState;
    tokens: { P1?: string; P2?: string };
    sockets: Set<{ send: (data: string) => void; viewerId: PlayerId }>;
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

const app = new Elysia()
    .use(cors())
    // สร้างห้องใหม่ (คนสร้างได้นั่ง P1)
    .post('/rooms', () => {
        const id = makeRoomId();
        const token = makeToken();
        const room: Room = {
            id,
            state: createInitialState(allCards as any),
            tokens: { P1: token },
            sockets: new Set(),
        };
        rooms.set(id, room);
        return {
            roomId: id,
            playerId: 'P1' as PlayerId,
            token,
            state: sanitizeStateForViewer(room.state, 'P1'),
        };
    })
    // เข้าห้อง (เพื่อนได้นั่ง P2)
    .post('/rooms/:roomId/join', ({ params, set }) => {
        const room = rooms.get(params.roomId.toUpperCase());
        if (!room) {
            set.status = 404;
            return { error: 'ไม่พบห้องนี้' };
        }
        if (room.tokens.P2) {
            set.status = 409;
            return { error: 'ห้องเต็มแล้ว (2/2)' };
        }
        const token = makeToken();
        room.tokens.P2 = token;
        broadcastRoom(room);
        return {
            roomId: room.id,
            playerId: 'P2' as PlayerId,
            token,
            state: sanitizeStateForViewer(room.state, 'P2'),
        };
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
    // รีเซ็ตเกมในห้อง
    .post('/rooms/:roomId/game/reset', ({ params, body, set }) => {
        const auth = getAuthorizedRoom(params.roomId, (body as any)?.token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        auth.room.state = createInitialState(allCards as any);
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
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        playCard(auth.room.state, auth.viewerId, instanceId, slotIndex);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/game/draw', ({ params, body, set }) => {
        const { token } = body as { token: string };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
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
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        nextPhase(auth.room.state);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/unit/toggle-rest', ({ params, body, set }) => {
        const { token, slotIndex } = body as { token: string; slotIndex: number };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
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
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        attackUnit(auth.room.state, auth.viewerId, slotIndex);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/cmd/activate', ({ params, body, set }) => {
        const { token, slotIndex } = body as { token: string; slotIndex: number };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        if (auth.room.state.activePlayerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่เทิร์นของคุณ' };
        }
        activateCommand(auth.room.state, auth.viewerId, slotIndex);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/hand/discard', ({ params, body, set }) => {
        const { token, instanceId } = body as { token: string; instanceId: string };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        discardFromHand(auth.room.state, auth.viewerId, instanceId);
        broadcastRoom(auth.room);
        return sanitizeStateForViewer(auth.room.state, auth.viewerId);
    })
    .post('/rooms/:roomId/pending/resolve', ({ params, body, set }) => {
        const { token, ...answer } = body as { token: string;[k: string]: unknown };
        const auth = getAuthorizedRoom(params.roomId, token);
        if (!auth) {
            set.status = 401;
            return { error: 'Unauthorized' };
        }
        if (auth.room.state.pendingAction?.playerId !== auth.viewerId) {
            set.status = 403;
            return { error: 'ไม่ใช่ผู้ที่ต้องตัดสินใจตอนนี้' };
        }
        resolvePendingAction(auth.room.state, auth.viewerId, answer as any);
        broadcastRoom(auth.room);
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

        // คืนที่นั่ง (ลบ token ของฝั่งที่ออก)
        if (viewerId === 'P1') room.tokens.P1 = undefined;
        if (viewerId === 'P2') room.tokens.P2 = undefined;

        // ปิด socket ของฝั่งที่ออกและเอาออกจากห้อง
        for (const client of [...room.sockets]) {
            if (client.viewerId === viewerId) {
                room.sockets.delete(client);
            }
        }

        room.state.logs.push(`${viewerId} ออกจากห้อง`);

        if (!room.tokens.P1 && !room.tokens.P2 && room.sockets.size === 0) {
            rooms.delete(roomId);
            return { ok: true, roomDeleted: true };
        }

        broadcastRoom(room);
        return { ok: true, roomDeleted: false };
    })
    .listen(3000);

console.log(`Server listening on http://localhost:${app.server?.port}`);