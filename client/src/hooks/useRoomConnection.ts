import { useCallback, useEffect, useState } from 'react';
import type { GameState } from '../../../shared/types';
import {
  API_URL,
  WS_URL,
  leaveRoom,
  postRoomAction,
  type RoomJoinResponse,
  type RoomMode,
  type RoomSession,
} from '../lib/roomApi';

const SESSION_STORAGE_KEY = 'tcg_room_session';

function syncRoomQueryParam(roomId: string | null) {
  const url = new URL(window.location.href);
  if (roomId) url.searchParams.set('room', roomId);
  else url.searchParams.delete('room');
  window.history.replaceState({}, '', url.toString());
}

export function useRoomConnection(onErrorToast: (text: string) => void) {
  const [session, setSession] = useState<RoomSession | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [roomMode, setRoomMode] = useState<RoomMode>('normal');
  const [showTutorial, setShowTutorial] = useState(false);

  // Restore saved room session once on mount
  useEffect(() => {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return;
    try {
      const saved = JSON.parse(raw) as RoomSession;
      fetch(`${API_URL}/rooms/${saved.roomId}/state?token=${saved.token}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data?.players) {
            setSession(saved);
            setState(data);
          } else {
            sessionStorage.removeItem(SESSION_STORAGE_KEY);
          }
        })
        .catch(() => sessionStorage.removeItem(SESSION_STORAGE_KEY));
    } catch {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    }
  }, []);

  // Live room state sync via WebSocket with auto-reconnect
  useEffect(() => {
    if (!session) return;
    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let ws: WebSocket;

    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws/${session.roomId}?token=${session.token}`);
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'STATE' && msg.state?.players) setState(msg.state);
      };
      ws.onclose = () => {
        if (!closedByCleanup) reconnectTimer = setTimeout(connect, 1500);
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [session]);

  const runAction = useCallback(
    async (path: string, payload?: Record<string, unknown>) => {
      if (!session) return false;
      const res = await postRoomAction(session, path, payload);
      if (!res.ok) {
        const errMsg = (res.data as { error?: string } | undefined)?.error ?? `HTTP ${res.status}`;
        console.error(`POST ${path} error:`, res.status, res.data);
        onErrorToast(`ผิดพลาด (${path}): ${errMsg}`);
        return false;
      }
      const data = res.data as GameState;
      if (data?.players) setState(data);
      return true;
    },
    [session, onErrorToast]
  );

  const enterRoom = useCallback((res: RoomJoinResponse, forceTutorial = false) => {
    const nextSession = { roomId: res.roomId, playerId: res.playerId, token: res.token };
    sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(nextSession));
    syncRoomQueryParam(res.roomId);

    const mode: RoomMode = forceTutorial || res.mode === 'tutorial' ? 'tutorial' : 'normal';
    setRoomMode(mode);
    setShowTutorial(mode === 'tutorial');
    setSession(nextSession);
    setState(res.state);
  }, []);

  const disconnectRoom = useCallback(async () => {
    const currentSession = session;
    sessionStorage.removeItem(SESSION_STORAGE_KEY);
    syncRoomQueryParam(null);

    setSession(null);
    setState(null);
    setRoomMode('normal');
    setShowTutorial(false);

    if (currentSession) {
      try {
        await leaveRoom(currentSession);
      } catch {
        // ignore network error on leave
      }
    }
  }, [session]);

  return {
    session,
    state,
    roomMode,
    showTutorial,
    setShowTutorial,
    runAction,
    enterRoom,
    disconnectRoom,
  };
}