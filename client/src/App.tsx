import { useCallback, useEffect, useRef, useState } from 'react';
import type { CardInstance, PendingAnswer } from '../../shared/types';
import { CardInspectorPanel } from './components/CardInspectorPanel';
import { FieldZone } from './components/FieldZone';
import { GameModals } from './components/GameModals';
import { HandZone } from './components/HandZone';
import { LobbyScreen } from './components/LobbyScreen';
import { SetupModals } from './components/SetupModals';
import { TriggerBanner } from './components/TriggerBanner';
import type { InspectTarget, ViewingPile } from './components/uiStyles';
import { useLogToasts, type ToastItem } from './hooks/useLogToasts';
import { useRoomConnection } from './hooks/useRoomConnection';
import type { RoomJoinResponse } from './lib/roomApi';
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

function ToastStack({ toasts }: { toasts: ToastItem[] }) {
  if (toasts.length === 0) return null;
  return (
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
  );
}

export default function App() {
  const [selectedToDiscard, setSelectedToDiscard] = useState<string[]>([]);
  const [selectedCardToPlay, setSelectedCardToPlay] = useState<string | null>(null);
  const [confirmSkillCard, setConfirmSkillCard] = useState<CardInstance | null>(null);
  const [replacingCmdSlot, setReplacingCmdSlot] = useState<number | null>(null);
  const [viewingPile, setViewingPile] = useState<ViewingPile>(null);
  const [inspectedTarget, setInspectedTarget] = useState<InspectTarget | null>(null);
  const [inspectTab, setInspectTab] = useState<'char' | 'cmd'>('char');
  const [showLog, setShowLog] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const [selectedMulliganIds, setSelectedMulliganIds] = useState<string[]>([]);

  const toastRef = useRef<((text: string, delayMs?: number, durationMs?: number) => void) | null>(null);
  const handleErrorToast = useCallback((text: string) => {
    toastRef.current?.(text, 0, 2400);
  }, []);

  const {
    session,
    state,
    roomMode,
    showTutorial,
    setShowTutorial,
    runAction,
    enterRoom,
    disconnectRoom,
  } = useRoomConnection(handleErrorToast);

  const { toasts, scheduleToast, resetLogCursor } = useLogToasts(state?.logs);
  toastRef.current = scheduleToast;

  const clearSelectionStates = useCallback(() => {
    setSelectedToDiscard([]);
    setSelectedCardToPlay(null);
    setConfirmSkillCard(null);
    setReplacingCmdSlot(null);
    setSelectedMulliganIds([]);
  }, []);

  const inspectCard = (info: FieldInspectArg) => {
    setInspectTab('char');
    setInspectedTarget(normalizeInspectTarget(info));
  };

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

  // ตรวจจับการจบเทิร์นอัตโนมัติ (auto-end) จากฝั่ง Server เพื่อปลดล็อก Tutorial END_TURN
  const prevActiveRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!session || !state) return;
    const myId = session.playerId;
    if (prevActiveRef.current === myId && state.activePlayerId !== myId) {
      tutorial.completeAction('END_TURN');
    }
    prevActiveRef.current = state.activePlayerId;
  }, [session, state?.activePlayerId, tutorial]);

  const handleEnteredRoom = (res: RoomJoinResponse) => {
    enterRoom(res, false);
  };

  const handleStartTutorial = (res: RoomJoinResponse) => {
    setShowTutorial(true);
    enterRoom(res, true);
  };

  const handleLeaveRoom = async () => {
    setViewingPile(null);
    setInspectedTarget(null);
    setInspectTab('char');
    setShowLog(false);
    clearSelectionStates();
    resetLogCursor();
    await disconnectRoom();
  };

  if (!session || !state) {
    return <LobbyScreen onEnteredRoom={handleEnteredRoom} onStartTutorial={handleStartTutorial} />;
  }

  const myId = session.playerId;
  const oppId = myId === 'P1' ? 'P2' : 'P1';
  const myPlayer = state.players[myId]!;
  const oppPlayer = state.players[oppId];
  const myPenalty = myPlayer.endTurnScorePenalty ?? 0;
  const oppPenalty = oppPlayer?.endTurnScorePenalty ?? 0;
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
      (!isSetupBlocked && ((isMyTurn && state.phase === 'MAIN') || (mustDiscard && isMyTurn))));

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
      prev.includes(instanceId) ? prev.filter((id) => id !== instanceId) : [...prev, instanceId]
    );
  };

  const handleConfirmMulligan = async (instanceIds: string[]) => {
    const ok = await runAction('/mulligan', { instanceIds });
    if (ok) {
      setSelectedMulliganIds([]);
      tutorial.completeAction('MULLIGAN');
    }
  };

  const handleReset = async () => {
    await runAction('/game/reset');
    setViewingPile(null);
    setInspectedTarget(null);
    setInspectTab('char');
    clearSelectionStates();
    resetLogCursor();
  };

  const handleToggleDiscard = (instanceId: string) => {
    setSelectedToDiscard((prev) => {
      if (prev.includes(instanceId)) return prev.filter((id) => id !== instanceId);
      if (prev.length >= excessHand) return prev;
      return [...prev, instanceId];
    });
  };

  const handleCardClick = (card: CardInstance) => {
    inspectCard({ card: card.card, sourceLabel: 'บนมือ', attachedCommand: null });

    if (needMulligan) return handleToggleMulligan(card.instanceId);
    if (mustDiscard && isMyTurn) return handleToggleDiscard(card.instanceId);
    if (isSetupBlocked || state.phase !== 'MAIN' || !isMyTurn) return;

    if (card.card.type === 'Skill') {
      if (!tutorial.canPerform('PLAY_SKILL_OR_OVERWRITE')) return;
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
              type="button"
              onClick={() => navigator.clipboard.writeText(session.roomId)}
              className="cursor-pointer rounded bg-amber-500/20 px-2 py-0.5 text-xs font-semibold text-amber-300 hover:bg-amber-500/30"
            >
              Room: {session.roomId} • คุณคือ {myId}
            </button>
            <span className="rounded bg-indigo-500/20 px-2 py-0.5 text-xs font-semibold text-indigo-300">
              Turn {state.turnNumber} • {state.activePlayerId} • {state.phase} Phase
            </span>
            <span
              title="แต้ม Command ของยูนิตที่ Stand จะคำนวณตอนเริ่มเทิร์นถัดไป (ก่อน Stand และติด Command ใหม่)"
              className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-300"
            >
              นับแต้มต้นเทิร์น • ตีหลุด Stand ได้ 1/เทิร์น
            </span>
            {myPenalty > 0 && (
              <span className="rounded bg-rose-500/25 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
                SKL_04: เรา -{myPenalty} แต้มต้นเทิร์นหน้า
              </span>
            )}
            {oppPenalty > 0 && (
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-200">
                SKL_04: {oppId} -{oppPenalty} แต้มต้นเทิร์นหน้า
              </span>
            )}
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
              type="button"
              onClick={() => setShowDebug((v) => !v)}
              className={`cursor-pointer rounded-lg border px-2.5 py-1 text-xs transition ${showDebug
                ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                : 'border-slate-700 bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-slate-200'
                }`}
            >
              {showDebug ? 'Debug: ON' : 'Debug: OFF'}
            </button>
            <button
              type="button"
              onClick={() => setShowLog((v) => !v)}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              {showLog ? 'ซ่อน Log' : `Log (${state.logs.length})`}
            </button>
            <button
              type="button"
              disabled={
                !isMyTurn ||
                (mustDiscard && isMyTurn) ||
                Boolean(state.winnerId) ||
                isSetupBlocked
              }
              onClick={async () => {
                const wasEndPhase = state.phase === 'END' || mustDiscard;
                if (wasEndPhase && !tutorial.canPerform('END_TURN')) return;
                const ok = await runAction('/game/next-phase');
                if (ok && wasEndPhase) tutorial.completeAction('END_TURN');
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
                    ? 'จบเทิร์น (นับต้นเทิร์นหน้า)'
                    : 'Next Phase →'}
            </button>
            <button
              type="button"
              onClick={handleReset}
              className="cursor-pointer rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              Reset Game
            </button>
            <button
              type="button"
              onClick={handleLeaveRoom}
              className="cursor-pointer rounded-lg border border-amber-500/40 bg-slate-800 px-2.5 py-1 text-xs text-amber-300 hover:bg-slate-700"
            >
              ออกจากห้อง
            </button>
          </div>
        </header>

        {showDebug && (
          <div className="shrink-0 rounded-lg border border-amber-500/40 bg-slate-900/95 px-3 py-1.5 font-mono text-[11px] text-amber-200">
            Turn={state.turnNumber} | Active={state.activePlayerId} | Phase={state.phase} | Setup={state.setupPhase ?? 'DONE'} | Pending={state.pendingAction?.type ?? 'NONE'} | P1={state.players.P1?.score ?? 0}/{state.players.P1?.targetScore ?? 0} (pen:{state.players.P1?.endTurnScorePenalty ?? 0}) | P2={state.players.P2?.score ?? 0}/{state.players.P2?.targetScore ?? 0} (pen:{state.players.P2?.endTurnScorePenalty ?? 0})
          </div>
        )}

        <SetupModals
          state={state}
          session={session}
          myId={myId}
          onChooseOrder={(choice) => void runAction('/setup/choose-order', { choice })}
          onLeaveRoom={() => void handleLeaveRoom()}
        />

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
                    type="button"
                    onClick={() => void handleConfirmMulligan([])}
                    className="cursor-pointer rounded-lg border border-slate-600 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-slate-700"
                  >
                    เก็บมือเดิม
                  </button>
                  <button
                    type="button"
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
                  End Phase: มือเกินลิมิต ({myPlayer.hand.length}/{myPlayer.maxHandSize}) • แต้ม Command จะไปนับต้นเทิร์นถัดไป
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
                const isOverwrite = Boolean(myPlayer.slots[slotIndex]);
                const actionKind = isOverwrite ? 'PLAY_SKILL_OR_OVERWRITE' : 'PLAY_CHAR';

                if (!tutorial.canPerform(actionKind)) return;
                const ok = await runAction('/game/play', {
                  instanceId: selectedCardToPlay,
                  slotIndex,
                });
                setSelectedCardToPlay(null);
                if (ok) {
                  tutorial.completeAction(actionKind);
                }
              }}
              onAttackSlot={(slotIndex) => handleFieldAction('/unit/attack', { slotIndex })}
              onToggleRestSlot={(slotIndex) => handleFieldAction('/unit/toggle-rest', { slotIndex })}
              onActivateCmdSlot={async (slotIndex) => {
                if (isSetupBlocked) return;
                await runAction('/cmd/activate', { slotIndex });
              }}
              onOpenReplaceCmd={(slotIndex) => {
                if (isSetupBlocked || !tutorial.canPerform('REPLACE_CMD')) return;
                setReplacingCmdSlot(slotIndex);
              }}
              onViewPile={setViewingPile}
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

          <CardInspectorPanel
            inspectedTarget={inspectedTarget}
            inspectTab={inspectTab}
            onClear={() => {
              setInspectedTarget(null);
              setInspectTab('char');
            }}
          />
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
          if (isSetupBlocked || !tutorial.canPerform('PLAY_SKILL_OR_OVERWRITE')) return;
          const ok = await runAction('/game/play', { instanceId });
          if (ok) {
            setConfirmSkillCard(null);
            tutorial.completeAction('PLAY_SKILL_OR_OVERWRITE');
          }
        }}
        onReplaceCommand={async (slotIndex, discardInstanceId) => {
          if (isSetupBlocked || !tutorial.canPerform('REPLACE_CMD')) return;
          const ok = await runAction('/unit/replace-command', { slotIndex, discardInstanceId });
          if (ok) {
            setReplacingCmdSlot(null);
            tutorial.completeAction('REPLACE_CMD');
          }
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
        onSkip={tutorial.skipStep}
        onClose={() => void handleLeaveRoom()}
      />

      <TriggerBanner logs={state.logs} />
      <ToastStack toasts={toasts} />
    </div>
  );
}