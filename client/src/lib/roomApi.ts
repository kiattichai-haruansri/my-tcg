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

const isBrowser = typeof window !== 'undefined';

function getDefaultApiUrl(): string {
  if (import.meta.env.VITE_API_URL) return import.meta.env.VITE_API_URL;
  if (!isBrowser) return 'http://localhost:3000';

  const { protocol, hostname, port, origin } = window.location;
  // ตอนรัน Vite dev แยกพอร์ต ให้ชี้ไปที่ backend พอร์ต 3000
  if (port === '5173') return `${protocol}//${hostname}:3000`;
  // ตอนเปิดผ่าน tunnel หรือ server ที่เสิร์ฟ dist เอง ให้ใช้ origin เดียวกัน
  return origin;
}

function getDefaultWsUrl(apiUrl: string): string {
  if (import.meta.env.VITE_WS_URL) return import.meta.env.VITE_WS_URL;
  if (!isBrowser) return 'ws://localhost:3000';
  return apiUrl.replace(/^http(s?):\/\//i, 'ws$1://');
}

export const API_URL = getDefaultApiUrl();
export const WS_URL = getDefaultWsUrl(API_URL);

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  const raw = await res.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function createRoomWithDeck(
  payload: { mode?: RoomMode; deck?: DeckPayload } = {}
): Promise<RoomJoinResponse> {
  const res = await fetch(`${API_URL}/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await parseJsonSafe<RoomJoinResponse>(res);
  if (!res.ok) {
    throw new Error(data?.error || `Create room failed: ${res.status}`);
  }
  if (!data) {
    throw new Error(`Empty response from server (${res.status}) at ${API_URL}`);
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
  const data =
    (await parseJsonSafe<RoomJoinResponse>(res)) ??
    ({ error: `Empty/invalid response (${res.status})` } as RoomJoinResponse);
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

  const raw = await res.text();
  if (!res.ok) {
    return { ok: false, status: res.status, data: raw };
  }
  if (!raw) {
    return { ok: true, status: res.status, data: null };
  }
  try {
    return { ok: true, status: res.status, data: JSON.parse(raw) };
  } catch {
    return { ok: true, status: res.status, data: raw };
  }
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
  const res = await fetch(`${API_URL}/rooms/${roomId}/setup/choose-order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, choice }),
  });
  return parseJsonSafe(res);
}

export async function submitMulligan(
  roomId: string,
  token: string,
  instanceIds: string[]
) {
  const res = await fetch(`${API_URL}/rooms/${roomId}/mulligan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, instanceIds }),
  });
  return parseJsonSafe(res);
}