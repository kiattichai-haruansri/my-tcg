import type { GameState } from '../../../shared/types';

export type PlayerId = 'P1' | 'P2';
export type RoomMode = 'normal' | 'tutorial';

export interface DeckPayload {
  id?: string;
  name?: string;
  mainDeckIds: string[];
  commandDeckIds: string[];
}

export interface RoomSession {
  roomId: string;
  playerId: PlayerId;
  token: string;
}

export interface RoomJoinResponse extends RoomSession {
  mode?: RoomMode;
  state: GameState;
  error?: string;
}

export const API_URL = 'http://localhost:3000';
export const WS_URL = 'ws://localhost:3000';

export async function createRoomWithDeck(
  payload: { mode?: RoomMode; deck?: DeckPayload } = {}
): Promise<RoomJoinResponse> {
  const res = await fetch(`${API_URL}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as RoomJoinResponse;
  if (!res.ok) {
    throw new Error(data.error || `Create room failed: ${res.status}`);
  }
  return data;
}

export async function createRoom(mode: RoomMode = 'normal'): Promise<RoomJoinResponse> {
  return createRoomWithDeck({ mode });
}

export async function joinRoomWithDeck(
  roomId: string,
  payload: { deck?: DeckPayload } = {}
): Promise<{ ok: boolean; data: RoomJoinResponse }> {
  const code = roomId.trim().toUpperCase();
  const res = await fetch(`${API_URL}/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json()) as RoomJoinResponse;
  return { ok: res.ok, data };
}

export async function joinRoom(
  roomId: string,
  deck?: DeckPayload
): Promise<{ ok: boolean; data: RoomJoinResponse }> {
  return joinRoomWithDeck(roomId, { deck });
}

export async function postRoomAction(
  session: RoomSession,
  path: string,
  payload?: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: unknown }> {
  const res = await fetch(`${API_URL}/rooms/${session.roomId}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, token: session.token }),
  });

  if (!res.ok) {
    return { ok: false, status: res.status, data: await res.text() };
  }
  return { ok: true, status: res.status, data: await res.json() };
}

export async function leaveRoom(session: RoomSession): Promise<void> {
  await fetch(`${API_URL}/rooms/${session.roomId}/leave`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: session.token }),
  });
}

export async function chooseTurnOrder(
  roomId: string,
  token: string,
  choice: 'FIRST' | 'SECOND'
) {
  const res = await fetch(`/rooms/${roomId}/setup/choose-order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, choice }),
  });
  return res.json();
}

export async function submitMulligan(
  roomId: string,
  token: string,
  instanceIds: string[]
) {
  const res = await fetch(`/rooms/${roomId}/mulligan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, instanceIds }),
  });
  return res.json();
}