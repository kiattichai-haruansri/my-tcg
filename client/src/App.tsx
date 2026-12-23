import { useEffect, useRef, useState } from 'react';
import type { CardInstance, GameState, PendingAnswer } from '../../shared/types';
import { FieldZone } from './components/FieldZone';
import { GameModals } from './components/GameModals';
import { HandZone } from './components/HandZone';
import { LobbyScreen } from './components/LobbyScreen';
import type { ViewingPile } from './components/uiStyles';
import {
  leaveRoom,
  API_URL,
  postRoomAction,
  WS_URL,
  type RoomJoinResponse,
  type RoomMode,
  type RoomSession,
} from './lib/roomApi';
import { TutorialOverlay } from './tutorial/TutorialOverlay';
import { useTutorialRunner } from './tutorial/useTutorialRunner';

export default function App() {
  const [session, setSession] = useState<RoomSession | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [selectedToDiscard, setSelectedToDiscard] = useState<string[]>([]);
  const [selectedCardToPlay, setSelectedCardToPlay] = useState<string | null>(null);
  const [confirmSkillCard, setConfirmSkillCard] = useState<CardInstance | null>(null);
  const [replacingCmdSlot, setReplacingCmdSlot] = useState<number | null>(null);
  const [viewingPile, setViewingPile] = useState<ViewingPile>(null);
  const [showLog, setShowLog] = useState(false);
  const [roomMode, setRoomMode] = useState<RoomMode>('normal');
  const [showTutorial, setShowTutorial] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [selectedMulliganIds, setSelectedMulliganIds] = useState<string[]>([]);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const lastLogCountRef = useRef(0);
  const toastIdRef = useRef(0);

  useEffect(() => {
    const logs = state?.logs ?? [];
    if (logs.length === 0) {
      lastLogCountRef.current = 0;
      setToasts([]);
      return;
    }

    // กรณี Reset Game หรือเปลี่ยนห้อง (จำนวน log ลดลง)
    if (logs.length < lastLogCountRef.current) {
      lastLogCountRef.current = logs.length;
      setToasts([]);
      return;
    }

    // รอบแรกที่เข้าห้อง: จำจำนวนไว้เฉยๆ ไม่ต้องเด้ง log เก่าย้อนหลัง
    if (lastLogCountRef.current === 0) {
      lastLogCountRef.current = logs.length;
      return;
    }

    if (logs.length > lastLogCountRef.current) {
      const newLogs = logs.slice(lastLogCountRef.current);
      lastLogCountRef.current = logs.length;

      newLogs.forEach((text, index) => {
        const delay = index * 550; // เหลื่อมกัน 0.55 วิ ถ้ามาพร้อมกันหลายบรรทัด
        const id = ++toastIdRef.current;

        setTimeout(() => {
          setToasts((prev) => [...prev.slice(-2), { id, text }]); // โชว์พร้อมกันสูงสุด 3 อัน

          setTimeout(() => {
            setToasts((prev) => prev.filter((t) => t.id !== id));
          }, 2200); // ค้างไว้ 2.2 วินาทีแล้วหายไป
        }, delay);
      });
    }
  }, [state?.logs]);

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

  useEffect(() => {
    if (state?.setupPhase !== 'MULLIGAN') {
      setSelectedMulliganIds([]);
    }
  }, [state?.setupPhase]);

  const tutorial = useTutorialRunner(
    showTutorial && roomMode === 'tutorial' && Boolean(session),
    session?.roomId ?? null,
    state,
    session?.playerId ?? 'P1'
  );

  const runAction = async (path: string, payload?: Record<string, unknown>) => {
    if (!session) return false;
    const res = await postRoomAction(session, path, payload);
    if (!res.ok) {
      console.error(`POST ${path} error:`, res.status, res.data);
      return false;
    }
    const data = res.data as GameState;
    if (data?.players) setState(data);
    return true;
  };

  const handleEnteredRoom = (res: RoomJoinResponse) => {
    const nextSession = { roomId: res.roomId, playerId: res.playerId, token: res.token };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));

    // เปลี่ยน URL เฉพาะ query ?room=XXXX (ไม่รีโหลดหน้า)
    const url = new URL(window.location.href);
    url.searchParams.set('room', res.roomId);
    window.history.replaceState({}, '', url.toString());

    const mode: RoomMode = res.mode === 'tutorial' ? 'tutorial' : 'normal';
    setRoomMode(mode);
    setShowTutorial(mode === 'tutorial');
    setSession(nextSession);
    setState(res.state);
  };

  const handleStartTutorial = (res: RoomJoinResponse) => {
    setRoomMode('tutorial');
    setShowTutorial(true);
    handleEnteredRoom({ ...res, mode: 'tutorial' });
  };

  const handleLeaveRoom = async () => {
    const currentSession = session;
    sessionStorage.removeItem(STORAGE_KEY);

    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState({}, '', url.toString());

    setSession(null);
    setState(null);
    setRoomMode('normal');
    setShowTutorial(false);
    setSelectedToDiscard([]);
    setSelectedCardToPlay(null);
    setConfirmSkillCard(null);
    setReplacingCmdSlot(null);
    setViewingPile(null);
    setShowLog(false);
    setSelectedMulliganIds([]);
    lastLogCountRef.current = 0;
    setToasts([]);

    if (currentSession) {
      try {
        await leaveRoom(currentSession);
      } catch {
        // ignore network error on leave
      }
    }
  };

  if (!session || !state) {
    return <LobbyScreen onEnteredRoom={handleEnteredRoom} onStartTutorial={handleStartTutorial} />;
  }

  const myId = session.playerId;
  const oppId = myId === 'P1' ? 'P2' : 'P1';
  const myPlayer = state.players[myId]!;
  const oppPlayer = state.players[oppId]!;
  const isMyTurn = state.activePlayerId === myId;
  const excessHand = Math.max(0, myPlayer.hand.length - myPlayer.maxHandSize);
  const mustDiscard = state.phase === 'END' && excessHand > 0;
  const isMulliganPhase = state.setupPhase === 'MULLIGAN';
  const myMulliganDone = Boolean(state.mulliganDone?.[myId]);
  const needMulligan = isMulliganPhase && !myMulliganDone;
  const isSetupBlocked = Boolean(state.setupPhase) && state.setupPhase !== 'DONE';
  const highlightNextPhase = Boolean(tutorial.step?.highlight?.nextPhaseBtn);

  const handleToggleMulligan = (instanceId: string) => {
    setSelectedMulliganIds((prev) =>
      prev.includes(instanceId)
        ? prev.filter((id) => id !== instanceId)
        : [...prev, instanceId]
    );
  };

  const handleConfirmMulligan = async (instanceIds: string[]) => {
    const ok = await runAction('/mulligan', { instanceIds });
    if (ok) {
      setSelectedMulliganIds([]);
    }
  };

  const handleReset = async () => {
    await runAction('/game/reset');
    setSelectedToDiscard([]);
    setSelectedCardToPlay(null);
    setConfirmSkillCard(null);
    setReplacingCmdSlot(null);
    setViewingPile(null);
    setSelectedMulliganIds([]);
    lastLogCountRef.current = 0;
    setToasts([]);
  };

  const handleCardClick = (card: CardInstance) => {
    if (needMulligan) {
      handleToggleMulligan(card.instanceId);
      return;
    }
    if (isSetupBlocked) return;
    if (state.phase !== 'MAIN' || !isMyTurn) return;
    if (card.card.type === 'Skill') {
      if (!tutorial.canPerform('PLAY_SKILL')) return;
      setConfirmSkillCard(card);
      return;
    }
    if (card.card.type !== 'Character') {
      void runAction('/game/play', { instanceId: card.instanceId });
      return;
    }
    if (!tutorial.canPerform('PLAY_CHAR')) return;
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

  const handleFieldAction = async (path: string, payload?: Record<string, unknown>) => {
    if (isSetupBlocked) return;
    if (path === '/unit/attack') {
      if (!tutorial.canPerform('ATTACK_UNIT')) return;
      const ok = await runAction(path, payload);
      if (ok) tutorial.completeAction('ATTACK_UNIT');
      return;
    }
    await runAction(path, payload);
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
            {isMulliganPhase && (
              <span className="rounded bg-amber-500/20 px-2.5 py-0.5 text-xs font-semibold text-amber-300">
                MULLIGAN
              </span>
            )}
            {roomMode === 'tutorial' && (
              <span className="rounded bg-cyan-500/20 px-2.5 py-0.5 text-xs font-semibold text-cyan-300">
                Tutorial Mode
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setShowDebug((v) => !v)}
              className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs transition ${showDebug
                ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                }`}
            >
              {showDebug ? 'Debug: ON' : 'Debug: OFF'}
            </button>
            <button
              onClick={() => setShowLog((v) => !v)}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
            >
              {showLog ? 'ซ่อน Log' : `Log (${state.logs.length})`}
            </button>
            <button
              disabled={
                !isMyTurn ||
                (mustDiscard && isMyTurn) ||
                Boolean(state.winnerId) ||
                isSetupBlocked
              }
              onClick={async () => {
                const isEndingTurn = state.phase === 'END';
                if (isEndingTurn && !tutorial.canPerform('END_TURN')) return;
                const ok = await runAction('/game/next-phase');
                if (ok && isEndingTurn) tutorial.completeAction('END_TURN');
              }}
              className={`cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 ${highlightNextPhase
                ? 'animate-pulse ring-2 ring-cyan-400 shadow-[0_0_16px_rgba(34,211,238,0.65)]'
                : ''
                }`}
            >
              {isMulliganPhase
                ? 'รอ Mulligan'
                : mustDiscard && isMyTurn
                  ? `ต้องทิ้งอีก ${excessHand} ใบ`
                  : state.phase === 'END'
                    ? 'จบเทิร์น'
                    : 'Next Phase →'}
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

        {state.setupPhase === 'WAITING_P2' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
            <div className="w-full max-w-sm space-y-4 rounded-xl border border-slate-700 bg-slate-900 p-6 text-center text-white">
              <div>
                <p className="text-lg font-bold">รอผู้เล่นคนที่ 2 เข้าห้อง...</p>
                <p className="mt-2 text-sm text-slate-400">รหัสห้อง: {session.roomId}</p>
              </div>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => void navigator.clipboard.writeText(session.roomId)}
                  className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-slate-700"
                >
                  คัดลอกรหัส
                </button>
                <button
                  type="button"
                  onClick={() => void handleLeaveRoom()}
                  className="cursor-pointer rounded-lg border border-rose-500/50 bg-rose-950/60 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-900/70"
                >
                  ออกจากห้อง
                </button>
              </div>
            </div>
          </div>
        )}

        {state.setupPhase === 'CHOOSE_ORDER' && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
            <div className="w-full max-w-sm rounded-xl border border-slate-700 bg-slate-900 p-6 text-center text-white">
              {state.coinWinnerId === myId ? (
                <>
                  <p className="text-lg font-bold text-amber-400">คุณชนะการสุ่มเหรียญ!</p>
                  <p className="mt-1 text-sm text-slate-300">เลือกลำดับการเล่น</p>
                  <div className="mt-4 flex gap-3">
                    <button
                      onClick={() => void runAction('/setup/choose-order', { choice: 'FIRST' })}
                      className="flex-1 cursor-pointer rounded-lg bg-indigo-600 py-2.5 text-sm font-bold hover:bg-indigo-500"
                    >
                      เริ่มก่อน (First)
                    </button>
                    <button
                      onClick={() => void runAction('/setup/choose-order', { choice: 'SECOND' })}
                      className="flex-1 cursor-pointer rounded-lg bg-emerald-600 py-2.5 text-sm font-bold hover:bg-emerald-500"
                    >
                      เริ่มหลัง (Second)
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-lg font-bold">
                    {state.coinWinnerId} ชนะการสุ่มเหรียญ
                  </p>
                  <p className="mt-2 text-sm text-slate-400">
                    กำลังรออีกฝั่งเลือกว่าจะเริ่มก่อนหรือเริ่มหลัง...
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        {isMulliganPhase && (
          <div className="rounded-xl border border-amber-500/60 bg-amber-950/40 px-4 py-3 text-center">
            {!myMulliganDone ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-left">
                  <p className="text-sm font-bold text-amber-300">
                    เฟสเปลี่ยนมือเริ่มต้น (Mulligan) •{' '}
                    {state.firstPlayerId === myId ? 'คุณเริ่มก่อน (First)' : 'คุณเริ่มหลัง (Second)'}
                  </p>
                  <p className="text-xs text-slate-300">
                    คลิกการ์ดบนมือที่ต้องการเปลี่ยน (เลือกไว้ {selectedMulliganIds.length} ใบ)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void handleConfirmMulligan([])}
                    className="cursor-pointer rounded-lg border border-slate-600 bg-slate-800 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    เก็บมือเดิม
                  </button>
                  <button
                    disabled={selectedMulliganIds.length === 0}
                    onClick={() => void handleConfirmMulligan(selectedMulliganIds)}
                    className="cursor-pointer rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                  >
                    เปลี่ยนใบที่เลือก ({selectedMulliganIds.length})
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-sm font-semibold text-slate-300">
                ยืนยันมือเริ่มต้นแล้ว — กำลังรอ {oppId} เปลี่ยนมือ...
              </p>
            )}
          </div>
        )}

        {state.logs.length > 0 && (
          <div className="rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1.5 text-xs text-slate-300">
            <span className="mr-2 font-semibold text-cyan-400">ล่าสุด:</span>
            {state.logs[state.logs.length - 1]}
          </div>
        )}

        <main className="space-y-3">
          <FieldZone
            player={oppPlayer}
            state={state}
            isBottom={false}
            selectedCardToPlay={null}
            onAction={handleFieldAction}
            onSelectSlot={async () => { }}
            onOpenReplaceCmd={async () => { }}
            onViewPile={setViewingPile}
          />
          <FieldZone
            player={myPlayer}
            state={state}
            isBottom={true}
            showDebug={showDebug}
            selectedCardToPlay={selectedCardToPlay}
            onAction={handleFieldAction}
            onSelectSlot={async (slotIndex) => {
              if (isSetupBlocked) return;
              if (!selectedCardToPlay) return;
              if (!tutorial.canPerform('PLAY_CHAR')) return;
              const ok = await runAction('/game/play', {
                instanceId: selectedCardToPlay,
                slotIndex,
              });
              setSelectedCardToPlay(null);
              if (ok) tutorial.completeAction('PLAY_CHAR');
            }}
            onOpenReplaceCmd={(slotIndex) => {
              if (isSetupBlocked) return;
              if (!tutorial.canPerform('REPLACE_CMD')) return;
              setReplacingCmdSlot(slotIndex);
            }}
            onViewPile={setViewingPile}
            highlightSlotIndex={tutorial.step?.highlight?.mySlotIndex}
            highlightReplaceCmdSlot={tutorial.step?.highlight?.replaceCmdSlot}
          />
          <HandZone
            player={myPlayer}
            isMyTurn={isMyTurn || needMulligan}
            isMainPhase={state.phase === 'MAIN' || needMulligan}
            mustDiscard={mustDiscard || needMulligan}
            excessHand={needMulligan ? myPlayer.hand.length : excessHand}
            selectedToDiscard={needMulligan ? selectedMulliganIds : selectedToDiscard}
            selectedCardToPlay={selectedCardToPlay}
            onToggleDiscard={needMulligan ? handleToggleMulligan : handleToggleDiscard}
            onConfirmDiscard={
              needMulligan
                ? () => handleConfirmMulligan(selectedMulliganIds)
                : handleConfirmDiscard
            }
            onCardClick={handleCardClick}
            highlightCardId={tutorial.step?.highlight?.handCardId}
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
          if (isSetupBlocked) return;
          if (!tutorial.canPerform('PLAY_SKILL')) return;
          const ok = await runAction('/game/play', { instanceId });
          if (ok) tutorial.completeAction('PLAY_SKILL');
        }}
        onReplaceCommand={async (slotIndex, discardInstanceId) => {
          if (isSetupBlocked) return;
          if (!tutorial.canPerform('REPLACE_CMD')) return;
          const ok = await runAction('/unit/replace-command', { slotIndex, discardInstanceId });
          if (ok) tutorial.completeAction('REPLACE_CMD');
        }}
        onSubmitPending={handleSubmitPending}
      />

      <TutorialOverlay
        open={showTutorial}
        step={tutorial.step}
        stepIndex={tutorial.stepIndex}
        totalSteps={tutorial.totalSteps}
        isCompleted={tutorial.isCompleted}
        locked={tutorial.isLockedByAction}
        notice={tutorial.notice}
        onPrev={tutorial.prevStep}
        onNext={tutorial.nextStep}
        onClose={handleLeaveRoom}
      />
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed top-20 left-1/2 z-40 flex w-full max-w-md -translate-x-1/2 flex-col items-center gap-2 px-3">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className="w-full rounded-lg border border-cyan-400/50 bg-slate-900/95 px-4 py-2 text-center text-sm font-semibold text-cyan-100 shadow-[0_8px_24px_rgba(0,0,0,0.65)] backdrop-blur-sm transition-all"
            >
              {toast.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}