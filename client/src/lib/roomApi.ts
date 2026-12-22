import type { GameState } from '../../../shared/types';

export type PlayerId = 'P1' | 'P2';

export interface RoomSession {
  roomId: string;
  playerId: PlayerId;
  token: string;
}

export interface RoomJoinResponse extends RoomSession {
  state: GameState;
  error?: string;
}

export const API_URL = 'http://localhost:3000';
export const WS_URL = 'ws://localhost:3000';

export async function createRoom(): Promise<RoomJoinResponse> {
  const res = await fetch(`${API_URL}/rooms`, { method: 'POST' });
  return res.json();
}

export async function joinRoom(roomId: string): Promise<{ ok: boolean; data: RoomJoinResponse }> {
  const code = roomId.trim().toUpperCase();
  const res = await fetch(`${API_URL}/rooms/${code}/join`, { method: 'POST' });
  const data = await res.json();
  return { ok: res.ok, data };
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