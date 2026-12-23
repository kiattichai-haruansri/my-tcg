import { useEffect, useRef, useState } from 'react';
import type { CardInstance, GameState, PendingAnswer } from '../../shared/types';
import { FieldZone } from './components/FieldZone';
import { GameModals } from './components/GameModals';
import { HandZone } from './components/HandZone';
import { LobbyScreen } from './components/LobbyScreen';
import type { InspectTarget, ViewingPile } from './components/uiStyles';
import { getElementDotStyle } from './components/uiStyles';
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

type FieldInspectArg =
  | InspectTarget
  | {
    id?: string;
    name: string;
    type?: string;
    color?: string;
    cost?: number;
    points?: number;
    attack?: number;
    defense?: number;
    text?: string;
    isTrigger?: boolean;
    attackElements?: string[];
    weaknesses?: string[];
    sourceLabel?: string;
    attachedCommand?: InspectTarget['attachedCommand'];
  }
  | null;

function normalizeInspectTarget(info: FieldInspectArg): InspectTarget | null {
  if (!info) return null;

  if ('card' in info && info.card) {
    return {
      card: info.card,
      sourceLabel: info.sourceLabel,
      attachedCommand: info.attachedCommand ?? null,
    };
  }

  const shortInfo = info as Exclude<FieldInspectArg, InspectTarget | null>;

  return {
    card: {
      id: shortInfo.id ?? '',
      name: shortInfo.name,
      type: shortInfo.type,
      color: shortInfo.color,
      cost: shortInfo.cost,
      points: shortInfo.points,
      attack: shortInfo.attack,
      defense: shortInfo.defense,
      text: shortInfo.text,
      isTrigger: shortInfo.isTrigger,
      attackElements: shortInfo.attackElements,
      weaknesses: shortInfo.weaknesses,
    },
    sourceLabel: shortInfo.sourceLabel,
    attachedCommand: shortInfo.attachedCommand ?? null,
  };
}

export default function App() {
  const [session, setSession] = useState<RoomSession | null>(null);
  const [state, setState] = useState<GameState | null>(null);
  const [selectedToDiscard, setSelectedToDiscard] = useState<string[]>([]);
  const [selectedCardToPlay, setSelectedCardToPlay] = useState<string | null>(null);
  const [confirmSkillCard, setConfirmSkillCard] = useState<CardInstance | null>(null);
  const [replacingCmdSlot, setReplacingCmdSlot] = useState<number | null>(null);
  const [viewingPile, setViewingPile] = useState<ViewingPile>(null);
  const [inspectedTarget, setInspectedTarget] = useState<InspectTarget | null>(null);
  const [inspectTab, setInspectTab] = useState<'char' | 'cmd'>('char');
  const [showLog, setShowLog] = useState(false);
  const [roomMode, setRoomMode] = useState<RoomMode>('normal');
  const [showTutorial, setShowTutorial] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [selectedMulliganIds, setSelectedMulliganIds] = useState<string[]>([]);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const lastLogCountRef = useRef(0);
  const toastIdRef = useRef(0);

  const pushToast = (text: string) => {
    const id = ++toastIdRef.current;
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 2400);
  };

  const inspectCard = (info: FieldInspectArg) => {
    setInspectTab('char');
    setInspectedTarget(normalizeInspectTarget(info));
  };

  useEffect(() => {
    const logs = state?.logs ?? [];
    if (logs.length === 0) {
      lastLogCountRef.current = 0;
      setToasts([]);
      return;
    }

    if (logs.length < lastLogCountRef.current) {
      lastLogCountRef.current = logs.length;
      setToasts([]);
      return;
    }

    if (lastLogCountRef.current === 0) {
      lastLogCountRef.current = logs.length;
      return;
    }

    if (logs.length > lastLogCountRef.current) {
      const newLogs = logs.slice(lastLogCountRef.current);
      lastLogCountRef.current = logs.length;

      newLogs.forEach((text, index) => {
        const delay = index * 550;
        const id = ++toastIdRef.current;

        setTimeout(() => {
          setToasts((prev) => [...prev.slice(-2), { id, text }]);

          setTimeout(() => {
            setToasts((prev) => prev.filter((t) => t.id !== id));
          }, 2200);
        }, delay);
      });
    }
  }, [state?.logs]);

  const STORAGE_KEY = 'tcg_room_session';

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
        })
        .catch(() => {
          sessionStorage.removeItem(STORAGE_KEY);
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
      const errMsg =
        (res.data as { error?: string } | undefined)?.error ?? `HTTP ${res.status}`;
      console.error(`POST ${path} error:`, res.status, res.data);
      pushToast(`ผิดพลาด (${path}): ${errMsg}`);
      return false;
    }
    const data = res.data as GameState;
    if (data?.players) setState(data);
    return true;
  };

  const handleEnteredRoom = (res: RoomJoinResponse) => {
    const nextSession = { roomId: res.roomId, playerId: res.playerId, token: res.token };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(nextSession));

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
    setInspectedTarget(null);
    setInspectTab('char');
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
  const isMyTurn = state.activePlayerId === myId;
  const excessHand = Math.max(0, myPlayer.hand.length - myPlayer.maxHandSize);
  const mustDiscard = state.phase === 'END' && excessHand > 0;
  const isMulliganPhase = state.setupPhase === 'MULLIGAN';
  const myMulliganDone = Boolean(state.mulliganDone?.[myId]);
  const needMulligan = isMulliganPhase && !myMulliganDone;
  const isSetupBlocked = Boolean(state.setupPhase) && state.setupPhase !== 'DONE';
  const highlightNextPhase = Boolean(tutorial.step?.highlight?.nextPhaseBtn);
  const canInteractHand =
    !state.winnerId &&
    !state.pendingAction &&
    (needMulligan ||
      (!isSetupBlocked &&
        ((isMyTurn && state.phase === 'MAIN') || (mustDiscard && isMyTurn))));

  const selectionMode: 'NONE' | 'MULLIGAN' | 'DISCARD' = needMulligan
    ? 'MULLIGAN'
    : mustDiscard && isMyTurn
      ? 'DISCARD'
      : 'NONE';

  const selectedHandIds =
    selectionMode === 'MULLIGAN'
      ? selectedMulliganIds
      : selectionMode === 'DISCARD'
        ? selectedToDiscard
        : [];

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
    setInspectedTarget(null);
    setInspectTab('char');
    setSelectedMulliganIds([]);
    lastLogCountRef.current = 0;
    setToasts([]);
  };

  const handleToggleDiscard = (instanceId: string) => {
    setSelectedToDiscard((prev) => {
      if (prev.includes(instanceId)) return prev.filter((id) => id !== instanceId);
      if (prev.length >= excessHand) return prev;
      return [...prev, instanceId];
    });
  };

  const handleCardClick = (card: CardInstance) => {
    inspectCard({
      card: card.card,
      sourceLabel: 'บนมือ',
      attachedCommand: null,
    });
    if (needMulligan) {
      handleToggleMulligan(card.instanceId);
      return;
    }
    if (mustDiscard && isMyTurn) {
      handleToggleDiscard(card.instanceId);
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

  const handleConfirmDiscard = async () => {
    const targets = selectedToDiscard.slice(0, excessHand);
    for (const instanceId of targets) {
      const ok = await runAction('/hand/discard', { instanceId });
      if (!ok) break;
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
    <div className="flex h-screen flex-col overflow-hidden bg-slate-950 p-2.5 text-slate-100">
      <div className="mx-auto flex min-h-0 w-full max-w-[1460px] flex-1 flex-col gap-2">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-sm font-bold text-white">TCG Test Bench</h1>
            <button
              onClick={() => navigator.clipboard.writeText(session.roomId)}
              className="cursor-pointer rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/30"
            >
              Room: {session.roomId} • คุณคือ {myId}
            </button>
            <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-xs font-semibold text-indigo-300">
              Turn {state.turnNumber} • {state.activePlayerId} • {state.phase} Phase
            </span>
            {isMulliganPhase && (
              <span className="rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300">
                MULLIGAN
              </span>
            )}
            {roomMode === 'tutorial' && (
              <span className="rounded bg-cyan-500/20 px-2 py-0.5 text-xs font-semibold text-cyan-300">
                Tutorial Mode
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setShowDebug((v) => !v)}
              className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs transition ${showDebug
                ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                }`}
            >
              {showDebug ? 'Debug: ON' : 'Debug: OFF'}
            </button>
            <button
              onClick={() => setShowLog((v) => !v)}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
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
              className={`cursor-pointer rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400 ${highlightNextPhase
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
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              Reset Game
            </button>
            <button
              onClick={handleLeaveRoom}
              className="cursor-pointer rounded-lg border border-amber-500/40 bg-slate-800 px-2.5 py-1 text-xs text-amber-300 hover:bg-slate-700"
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
                  <p className="text-lg font-bold">{state.coinWinnerId} ชนะการสุ่มเหรียญ</p>
                  <p className="mt-2 text-sm text-slate-400">
                    กำลังรออีกฝั่งเลือกว่าจะเริ่มก่อนหรือเริ่มหลัง...
                  </p>
                </>
              )}
            </div>
          </div>
        )}

        {isMulliganPhase && (
          <div className="shrink-0 rounded-xl border border-amber-500/60 bg-amber-950/40 px-3.5 py-2 text-center">
            {!myMulliganDone ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-left">
                  <p className="text-xs font-bold text-amber-300">
                    เฟสเปลี่ยนมือเริ่มต้น (Mulligan) •{' '}
                    {state.firstPlayerId === myId ? 'คุณเริ่มก่อน (First)' : 'คุณเริ่มหลัง (Second)'}
                  </p>
                  <p className="text-[11px] text-slate-300">
                    คลิกการ์ดบนมือที่ต้องการเปลี่ยน (เลือกไว้ {selectedMulliganIds.length} ใบ)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => void handleConfirmMulligan([])}
                    className="cursor-pointer rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    เก็บมือเดิม
                  </button>
                  <button
                    disabled={selectedMulliganIds.length === 0}
                    onClick={() => void handleConfirmMulligan(selectedMulliganIds)}
                    className="cursor-pointer rounded-lg bg-amber-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                  >
                    เปลี่ยนใบที่เลือก ({selectedMulliganIds.length})
                  </button>
                </div>
              </div>
            ) : (
              <p className="text-xs font-semibold text-slate-300">
                ยืนยันมือเริ่มต้นแล้ว — กำลังรอ {oppId} เปลี่ยนมือ...
              </p>
            )}
          </div>
        )}

        {mustDiscard && isMyTurn && (
          <div className="shrink-0 rounded-xl border border-rose-500/60 bg-rose-950/40 px-3.5 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-left">
                <p className="text-xs font-bold text-rose-300">
                  End Phase: มือเกินลิมิต ({myPlayer.hand.length}/{myPlayer.maxHandSize})
                </p>
                <p className="text-[11px] text-slate-300">
                  คลิกการ์ดบนมือเพื่อเลือกทิ้งอีก {excessHand} ใบ (เลือกแล้ว {selectedToDiscard.length} ใบ)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedToDiscard([])}
                  className="cursor-pointer rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
                >
                  ล้างที่เลือก
                </button>
                <button
                  type="button"
                  disabled={selectedToDiscard.length !== excessHand}
                  onClick={() => void handleConfirmDiscard()}
                  className="cursor-pointer rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-rose-500 disabled:cursor-not-allowed disabled:bg-slate-700 disabled:text-slate-400"
                >
                  ยืนยันทิ้ง ({selectedToDiscard.length}/{excessHand})
                </button>
              </div>
            </div>
          </div>
        )}

        {state.logs.length > 0 && (
          <div className="shrink-0 truncate rounded-lg border border-slate-800 bg-slate-900/80 px-3 py-1 text-xs text-slate-300">
            <span className="mr-2 font-semibold text-cyan-400">ล่าสุด:</span>
            {state.logs[state.logs.length - 1]}
          </div>
        )}

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-2.5 lg:grid-cols-[1fr_290px]">
          <main className="flex min-h-0 flex-col gap-2 overflow-hidden">
            <FieldZone
              state={state}
              viewerId={myId}
              selectedSlot={null}
              isSelectingCardToPlay={Boolean(selectedCardToPlay)}
              onSelectSlot={async (slotIndex) => {
                if (isSetupBlocked || !selectedCardToPlay) return;
                if (!tutorial.canPerform('PLAY_CHAR')) return;
                const ok = await runAction('/game/play', {
                  instanceId: selectedCardToPlay,
                  slotIndex,
                });
                setSelectedCardToPlay(null);
                if (ok) tutorial.completeAction('PLAY_CHAR');
              }}
              onAttackSlot={async (slotIndex) => {
                await handleFieldAction('/unit/attack', { slotIndex });
              }}
              onToggleRestSlot={async (slotIndex) => {
                await handleFieldAction('/unit/toggle-rest', { slotIndex });
              }}
              onActivateCmdSlot={async (slotIndex) => {
                if (isSetupBlocked) return;
                await runAction('/cmd/activate', { slotIndex });
              }}
              onOpenReplaceCmd={(slotIndex) => {
                if (isSetupBlocked) return;
                if (!tutorial.canPerform('REPLACE_CMD')) return;
                setReplacingCmdSlot(slotIndex);
              }}
              onViewPile={(pile) => setViewingPile(pile)}
              onInspectCard={inspectCard}
            />

            <HandZone
              hand={myPlayer.hand}
              canPlay={canInteractHand}
              selectedSlot={null}
              selectedCardIds={selectedHandIds}
              selectionMode={selectionMode}
              onPlayCard={(instanceId) => {
                const found = myPlayer.hand.find((c) => c.instanceId === instanceId);
                if (found) handleCardClick(found);
              }}
              onInspectCard={inspectCard}
            />
          </main>

          <aside className="flex min-h-0 flex-col gap-2.5 overflow-y-auto rounded-xl border border-slate-800 bg-slate-900/90 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide text-cyan-300">
                Card Inspector
              </span>
              {inspectedTarget && (
                <button
                  type="button"
                  onClick={() => {
                    setInspectedTarget(null);
                    setInspectTab('char');
                  }}
                  className="cursor-pointer text-[11px] text-slate-400 hover:text-slate-200"
                >
                  ล้าง
                </button>
              )}
            </div>

            {inspectedTarget ? (
              <div className="space-y-2.5 text-xs">
                {inspectedTarget.sourceLabel && (
                  <div className="text-[11px] text-slate-400">{inspectedTarget.sourceLabel}</div>
                )}

                {inspectTab === 'cmd' && inspectedTarget.attachedCommand ? (
                  <div className="space-y-2">
                    <div className="text-sm font-bold text-amber-300">
                      {inspectedTarget.attachedCommand.name}
                    </div>
                    <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                      <span className="rounded bg-slate-800 px-2 py-0.5">
                        +{inspectedTarget.attachedCommand.points ?? 1} แต้ม
                      </span>
                      {inspectedTarget.attachedCommand.isTrigger && (
                        <span className="rounded bg-amber-600/30 px-2 py-0.5 text-amber-200">
                          TRIGGER
                        </span>
                      )}
                      <span className="rounded bg-slate-800 px-2 py-0.5">
                        {inspectedTarget.attachedCommand.usedThisTurn ? 'ใช้แล้วเทิร์นนี้' : 'พร้อมใช้'}
                      </span>
                    </div>
                    <p className="whitespace-pre-line rounded-lg bg-slate-950/80 p-2.5 leading-relaxed text-slate-200">
                      {inspectedTarget.attachedCommand.text || 'ไม่มีข้อความความสามารถ Command'}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="text-sm font-bold text-white">{inspectedTarget.card.name}</div>
                    <div className="flex flex-wrap gap-1.5 text-[11px] text-slate-300">
                      {inspectedTarget.card.type && (
                        <span className="rounded bg-slate-800 px-2 py-0.5">
                          {inspectedTarget.card.type}
                        </span>
                      )}
                      {inspectedTarget.card.color && (
                        <span className="rounded bg-slate-800 px-2 py-0.5">
                          {inspectedTarget.card.color}
                        </span>
                      )}
                      {inspectedTarget.card.cost != null && (
                        <span className="rounded bg-slate-800 px-2 py-0.5">
                          Cost {inspectedTarget.card.cost}
                        </span>
                      )}
                      {inspectedTarget.card.points != null && (
                        <span className="rounded bg-slate-800 px-2 py-0.5">
                          +{inspectedTarget.card.points} แต้ม
                        </span>
                      )}
                    </div>

                    {(inspectedTarget.card.attackElements?.length ||
                      inspectedTarget.card.weaknesses?.length) ? (
                      <div className="space-y-1.5 rounded bg-slate-950/70 p-2 text-[11px] text-slate-300">
                        {inspectedTarget.card.attackElements?.length ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-slate-400">ธาตุโจมตี:</span>
                            {inspectedTarget.card.attackElements.map((el, i) => (
                              <span key={`atk_${el}_${i}`} className="inline-flex items-center gap-1">
                                <span className={`h-2.5 w-2.5 rounded-full border ${getElementDotStyle(el)}`} />
                                <span>{el}</span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {inspectedTarget.card.weaknesses?.length ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-slate-400">จุดอ่อน:</span>
                            {inspectedTarget.card.weaknesses.map((el, i) => (
                              <span key={`weak_${el}_${i}`} className="inline-flex items-center gap-1">
                                <span className={`h-2.5 w-2.5 rounded-full border ${getElementDotStyle(el)}`} />
                                <span>{el}</span>
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    <p className="whitespace-pre-line rounded-lg bg-slate-950/80 p-2.5 leading-relaxed text-slate-200">
                      {inspectedTarget.card.text || 'ไม่มีข้อความเอฟเฟกต์'}
                    </p>

                    {inspectedTarget.attachedCommand && (
                      <div className="space-y-1 rounded-lg border border-amber-500/30 bg-amber-950/20 p-2 text-[11px]">
                        <div className="flex items-center justify-between gap-2 font-semibold text-amber-300">
                          <span className="truncate">CMD: {inspectedTarget.attachedCommand.name}</span>
                          <span className="shrink-0">+{inspectedTarget.attachedCommand.points ?? 1}</span>
                        </div>
                        <p className="whitespace-pre-line leading-relaxed text-slate-200">
                          {inspectedTarget.attachedCommand.text || 'ไม่มีข้อความความสามารถ Command'}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-400">
                ชี้หรือคลิกการ์ดบนมือ / สนามเรา / สนามคู่แข่งได้ตลอดเวลา (ไม่จำกัดเจ้าของเทิร์น)
              </p>
            )}
          </aside>
        </div>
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