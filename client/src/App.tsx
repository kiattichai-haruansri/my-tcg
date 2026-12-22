import { useEffect, useState } from 'react';
import type { CardInstance, GameState, PendingAnswer } from '../../shared/types';
import { FieldZone } from './components/FieldZone';
import { GameModals } from './components/GameModals';
import { HandZone } from './components/HandZone';
import { LobbyScreen } from './components/LobbyScreen';
import type { ViewingPile } from './components/uiStyles';
import { leaveRoom ,API_URL, postRoomAction, WS_URL, type RoomJoinResponse, type RoomSession } from './lib/roomApi';

export default function App() {
  const [session, setSession] = useState<RoomSession | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [selectedToDiscard, setSelectedToDiscard] = useState<string[]>([]);
  const [selectedCardToPlay, setSelectedCardToPlay] = useState<string | null>(null);
  const [confirmSkillCard, setConfirmSkillCard] = useState<CardInstance | null>(null);
  const [replacingCmdSlot, setReplacingCmdSlot] = useState<number | null>(null);
  const [viewingPile, setViewingPile] = useState<ViewingPile>(null);
  const [showLog, setShowLog] = useState(false);

  const STORAGE_KEY = 'tcg_room_session';

  // ตอนเริ่ม: กู้ session จากแท็บนี้ถ้ามี
  useEffect(() => {
    const raw = sessionStorage.getItem(STORAGE_KEY);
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
            sessionStorage.removeItem(STORAGE_KEY);
          }
        });
    } catch {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  useEffect(() => {
    if (!session) return;
    let closedByCleanup = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ws: WebSocket;

    const connect = () => {
      ws = new WebSocket(`${WS_URL}/ws/${session.roomId}?token=${session.token}`);
      ws.onmessage = (event) => {
        const msg = JSON.parse(event.data);
        if (msg.type === 'STATE' && msg.state?.players) setState(msg.state);
      };
      ws.onclose = () => {
        if (!closedByCleanup) timer = setTimeout(connect, 1500);
      };
    };

    connect();
    return () => {
      closedByCleanup = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    };
  }, [session]);

  useEffect(() => {
    setSelectedCardToPlay(null);
    setReplacingCmdSlot(null);
    setSelectedToDiscard([]);
    setConfirmSkillCard(null);
  }, [state?.turnNumber, state?.activePlayerId]);

  const runAction = async (path: string, payload?: Record<string, unknown>) => {
    if (!session) return;
    const res = await postRoomAction(session, path, payload);
    if (!res.ok) {
      console.error(`POST ${path} error:`, res.status, res.data);
      return;
    }
    const data = res.data as GameState;
    if (data?.players) setState(data);
  };

  const handleEnteredRoom = (res: RoomJoinResponse) => {
    const nextSession = { roomId: res.roomId, playerId: res.playerId, token: res.token };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));

    // เปลี่ยน URL เฉพาะ query ?room=XXXX (ไม่รีโหลดหน้า)
    const url = new URL(window.location.href);
    url.searchParams.set('room', res.roomId);
    window.history.replaceState({}, '', url.toString());

    setSession(nextSession);
    setState(res.state);
  };

  const handleLeaveRoom = async () => {
    const currentSession = session;
    sessionStorage.removeItem(STORAGE_KEY);

    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());

    setSession(null);
    setState(null);
    setSelectedToDiscard([]);
    setSelectedCardToPlay(null);
    setConfirmSkillCard(null);
    setReplacingCmdSlot(null);
    setViewingPile(null);
    setShowLog(false);

    if (currentSession) {
      try {
        await leaveRoom(currentSession);
      } catch {
        // ignore network error on leave
      }
    }
  };

  if (!session || !state) {
    return <LobbyScreen onEnteredRoom={handleEnteredRoom} />;
  }

  const myId = session.playerId;
  const oppId = myId === 'P1' ? 'P2' : 'P1';
  const myPlayer = state.players[myId]!;
  const oppPlayer = state.players[oppId]!;
  const isMyTurn = state.activePlayerId === myId;
  const excessHand = Math.max(0, myPlayer.hand.length - myPlayer.maxHandSize);
  const mustDiscard = state.phase === 'END' && excessHand > 0;

  const handleReset = async () => {
    await runAction('/game/reset');
    setSelectedToDiscard([]);
    setSelectedCardToPlay(null);
    setConfirmSkillCard(null);
    setReplacingCmdSlot(null);
    setViewingPile(null);
  };

  const handleCardClick = (card: CardInstance) => {
    if (state.phase !== 'MAIN' || !isMyTurn) return;
    if (card.card.type === 'Skill') {
      setConfirmSkillCard(card);
      return;
    }
    if (card.card.type !== 'Character') {
      void runAction('/game/play', { instanceId: card.instanceId });
      return;
    }
    setSelectedCardToPlay((prev) => (prev === card.instanceId ? null : card.instanceId));
  };

  const handleToggleDiscard = (instanceId: string) => {
    setSelectedToDiscard((prev) => {
      if (prev.includes(instanceId)) return prev.filter((id) => id !== instanceId);
      if (prev.length >= excessHand) return prev;
      return [...prev, instanceId];
    });
  };

  const handleConfirmDiscard = async () => {
    for (const instanceId of selectedToDiscard) {
      await runAction('/hand/discard', { instanceId });
    }
    setSelectedToDiscard([]);
  };

  const handleSubmitPending = async (answer: PendingAnswer) => {
    await runAction('/pending/resolve', answer as Record<string, unknown>);
  };

  return (
    <div className="min-h-screen bg-slate-950 p-3 text-slate-100">
      <div className="mx-auto max-w-[1400px] space-y-3">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-base font-bold text-white">TCG Test Bench</h1>
            <button
              onClick={() => navigator.clipboard.writeText(session.roomId)}
              className="cursor-pointer rounded bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/30"
            >
              Room: {session.roomId} • คุณคือ {myId}
            </button>
            <span className="rounded bg-indigo-500/20 px-2.5 py-0.5 text-xs font-semibold text-indigo-300">
              Turn {state.turnNumber} • {state.activePlayerId} • {state.phase} Phase
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowLog((v) => !v)}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              {showLog ? 'ซ่อน Log' : `Log (${state.logs.length})`}
            </button>
            <button
              disabled={!isMyTurn || (mustDiscard && isMyTurn) || Boolean(state.winnerId)}
              onClick={() => runAction('/game/next-phase')}
              className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
            >
              {mustDiscard && isMyTurn ? `ต้องทิ้งอีก ${excessHand} ใบ` : state.phase === 'END' ? 'จบเทิร์น' : 'Next Phase →'}
            </button>
            <button
              onClick={handleReset}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              Reset Game
            </button>
            <button
              onClick={handleLeaveRoom}
              className="cursor-pointer rounded-lg border border-amber-500/40 bg-slate-800 px-3 py-1.5 text-xs text-amber-300 hover:bg-slate-700"
            >
              ออกจากห้อง
            </button>
          </div>
        </header>

        <main className="space-y-3">
          <FieldZone
            player={oppPlayer}
            state={state}
            isBottom={false}
            selectedCardToPlay={null}
            onAction={runAction}
            onSelectSlot={async () => { }}
            onOpenReplaceCmd={() => { }}
            onViewPile={setViewingPile}
          />
          <FieldZone
            player={myPlayer}
            state={state}
            isBottom={true}
            selectedCardToPlay={selectedCardToPlay}
            onAction={runAction}
            onSelectSlot={async (slotIndex) => {
              if (!selectedCardToPlay) return;
              await runAction('/game/play', { instanceId: selectedCardToPlay, slotIndex });
              setSelectedCardToPlay(null);
            }}
            onOpenReplaceCmd={setReplacingCmdSlot}
            onViewPile={setViewingPile}
          />
          <HandZone
            player={myPlayer}
            isMyTurn={isMyTurn}
            isMainPhase={state.phase === 'MAIN'}
            mustDiscard={mustDiscard}
            excessHand={excessHand}
            selectedToDiscard={selectedToDiscard}
            selectedCardToPlay={selectedCardToPlay}
            onToggleDiscard={handleToggleDiscard}
            onConfirmDiscard={handleConfirmDiscard}
            onCardClick={handleCardClick}
          />
        </main>
      </div>

      <GameModals
        state={state}
        showLog={showLog}
        viewingPile={viewingPile}
        replacingCmdSlot={replacingCmdSlot}
        confirmSkillCard={confirmSkillCard}
        onCloseLog={() => setShowLog(false)}
        onClosePile={() => setViewingPile(null)}
        onCloseReplaceCmd={() => setReplacingCmdSlot(null)}
        onCloseConfirmSkill={() => setConfirmSkillCard(null)}
        onConfirmSkillPlay={async (instanceId) => {
          await runAction('/game/play', { instanceId });
        }}
        onReplaceCommand={async (slotIndex, discardInstanceId) => {
          await runAction('/unit/replace-command', { slotIndex, discardInstanceId });
        }}
        onSubmitPending={handleSubmitPending}
      />
    </div>
  );
}